from __future__ import annotations

import io
import json
import math
import os
import shutil
import threading
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps

from .activity import check_cancelled, emit
from .ocr_managed import compute_worker_count, iter_parallel_ordered, trim_process_memory
from .paths import data_dir, project_root

Image.MAX_IMAGE_PIXELS = 100_000_000
DEFAULT_PDF_IMPORT_SCALE = 4.0
MAX_PDF_RENDER_SIDE_PX = 16_000.0
MAX_PDF_RENDER_PIXELS = 96_000_000.0
ALLOWED_IMAGES = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"}
# Per-file ceilings.  They are enforced at the HTTP boundary *while* the body is
# read (see main.py) and again here as a last line of defence: a multi-gigabyte
# upload used to be buffered into RAM in full before the size check could say no.
MAX_IMAGE_BYTES = 150 * 1024 * 1024
MAX_PDF_BYTES = 500 * 1024 * 1024


class ProjectChangedError(Exception):
    """A long-running operation was based on an outdated project snapshot."""


class ProjectCorruptError(Exception):
    """A project file exists on disk but its JSON cannot be read.

    Raised instead of KeyError so a damaged project is never reported to the
    reader as "not found": that message told them their work had vanished and
    left no hint that the file was damaged and recoverable.
    """


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return uuid.uuid4().hex[:16]


def _replace_with_retry(source: Path, destination: Path, windows: bool | None = None) -> None:
    """Retry transient Windows sharing/AV locks during atomic file replacement."""
    windows = os.name == "nt" if windows is None else windows
    attempts = 7 if windows else 1
    for attempt in range(attempts):
        try:
            os.replace(source, destination)
            return
        except PermissionError:
            if attempt + 1 >= attempts:
                raise
            time.sleep(min(0.05 * (2 ** attempt), 0.8))


def atomic_bytes(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    temp = Path(name)
    try:
        handle = os.fdopen(descriptor, "wb")
        descriptor = -1
        with handle:
            handle.write(content)
        _replace_with_retry(temp, path)
    finally:
        if descriptor >= 0:
            os.close(descriptor)
        temp.unlink(missing_ok=True)


def atomic_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    # mkstemp creates a unique file with mode 0600 on POSIX before any
    # sensitive content is written. Keeping it in the destination directory
    # preserves atomic replacement and prevents concurrent writers colliding.
    descriptor, name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    temp = Path(name)
    try:
        handle = os.fdopen(descriptor, "w", encoding="utf-8")
        descriptor = -1
        with handle:
            handle.write(json.dumps(value, ensure_ascii=False, separators=(",", ":")))
        _replace_with_retry(temp, path)
    finally:
        if descriptor >= 0:
            os.close(descriptor)
        temp.unlink(missing_ok=True)


def read_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _client_blocks_are_stale(old: dict[str, Any], candidate: dict[str, Any]) -> bool:
    """True when the browser sends boxes from before the server's OCR run.

    The browser never clears the ``ocrCompleted`` flag - only the server sets
    it after a successful OCR run.  A window that is behind therefore sends the
    flag as false together with the boxes it knows, and applying those boxes
    would erase the recognized text (and the translation) of that page.
    """
    if not old.get("ocrCompleted"):
        return False
    if candidate.get("ocrCompleted"):
        return False
    return True


class ProjectStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._image_meta_cache: tuple[str, int, int, dict[str, dict[str, Any]]] | None = None
        self._list_summary_cache: dict[str, tuple[int, int, dict[str, Any]]] = {}
        (data_dir() / "projects").mkdir(parents=True, exist_ok=True)

    def reset_caches(self) -> None:
        with self._lock:
            self._image_meta_cache = None
            self._list_summary_cache.clear()
            (data_dir() / "projects").mkdir(parents=True, exist_ok=True)

    def create(self, name: str) -> dict[str, Any]:
        project_id = new_id()
        now = utc_now()
        clean_name = (name or "").strip()
        resolved_name = (clean_name or "پروژهٔ کمیک")[:120]
        state = {
            "id": project_id,
            "name": resolved_name,
            "createdAt": now,
            "updatedAt": now,
            "images": [],
            "settings": {
                "ocrEngine": "rapidocr-v6",
                "ocrLanguage": "eng",
                "ocrPageMode": "comic",
                "contrast": True,
                "contrastStrength": 1.0,
                "photoSharpen": False,
                "precise": True,
                "persianPreprocess": False,
                "eraseOriginal": True,
                "provider": "free",
                "targetLanguage": "fa",
                "output": {
                    "name": resolved_name,
                    "nameCustomized": False,
                    "seamless": False,
                    "uniformSize": False,
                    "twoPerPage": False,
                    "imageFormat": "orig",
                    "folderName": "",
                    "docxLayout": "visual",
                },
            },
        }
        root = project_root(project_id)
        (root / "images").mkdir(parents=True, exist_ok=True)
        (root / "exports").mkdir(parents=True, exist_ok=True)
        self.save(state)
        return state

    def list(self) -> list[dict[str, Any]]:
        result = []
        active_keys: set[str] = set()
        for path in (data_dir() / "projects").glob("*/project.json"):
            key = str(path)
            active_keys.add(key)
            try:
                st = path.stat()
            except OSError:
                continue
            cached = self._list_summary_cache.get(key)
            if cached is not None and cached[0] == st.st_mtime_ns and cached[1] == st.st_size:
                result.append(dict(cached[2]))
                continue
            state = read_json(path, {})
            if not isinstance(state, dict):
                state = {}
            if state.get("id"):
                images = state.get("images")
                summary = {
                    "id": state["id"], "name": state.get("name", "پروژه"),
                    "updatedAt": state.get("updatedAt", ""),
                    "images": len(images) if isinstance(images, list) else 0,
                }
                self._list_summary_cache[key] = (st.st_mtime_ns, st.st_size, summary)
                result.append(dict(summary))
            else:
                # The folder is there but its project.json cannot be parsed.
                # Dropping it from the list made the reader's whole project
                # disappear with no explanation; keep it listed and marked so
                # they can see it is damaged and restore a backup.
                directory = path.parent.name
                if directory.isascii() and directory.isalnum():
                    summary = {
                        "id": directory, "name": state.get("name") if isinstance(state.get("name"), str) and state.get("name") else "پروژهٔ آسیب‌دیده",
                        "updatedAt": state.get("updatedAt") if isinstance(state.get("updatedAt"), str) else "",
                        "images": 0, "damaged": True,
                    }
                    result.append(dict(summary))
        if len(self._list_summary_cache) > len(active_keys) + 8:
            for stale_key in list(self._list_summary_cache):
                if stale_key not in active_keys:
                    self._list_summary_cache.pop(stale_key, None)
        return sorted(result, key=lambda item: item["updatedAt"], reverse=True)

    def get(self, project_id: str) -> dict[str, Any]:
        if not project_id.isascii() or not project_id.isalnum():
            raise KeyError(project_id)
        path = project_root(project_id) / "project.json"
        if not path.is_file():
            raise KeyError(project_id)
        state = read_json(path, None)
        if not isinstance(state, dict) or not state.get("id"):
            raise ProjectCorruptError(project_id)
        # A truncated write or a hand-edited file used to reach the rest of the
        # app as a string or None and crash later with TypeError -> HTTP 500.
        # Repair the containers here so every caller works with real lists and
        # dicts; individual malformed entries are dropped by the callers below.
        if not isinstance(state.get("images"), list):
            state["images"] = []
        if not isinstance(state.get("settings"), dict):
            state["settings"] = {}
        if not isinstance(state.get("name"), str):
            state["name"] = ""
        state["images"] = [item for item in state["images"] if isinstance(item, dict) and item.get("id")]
        return state

    def save(self, state: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            state["updatedAt"] = utc_now()
            path = project_root(state["id"]) / "project.json"
            atomic_json(path, state)
            try:
                st = path.stat()
                meta_map = {
                    str(img["id"]): {k: v for k, v in img.items() if k != "blocks"}
                    for img in state.get("images", [])
                    if isinstance(img, dict) and img.get("id")
                }
                self._image_meta_cache = (str(state["id"]), st.st_mtime_ns, st.st_size, meta_map)
                self._list_summary_cache[str(path)] = (
                    st.st_mtime_ns,
                    st.st_size,
                    {
                        "id": state["id"],
                        "name": state.get("name", "پروژه"),
                        "updatedAt": state.get("updatedAt", ""),
                        "images": len(state.get("images", [])),
                    },
                )
            except OSError:
                self._image_meta_cache = None
            return state

    def save_if_unchanged(self, state: dict[str, Any], expected_updated_at: str) -> dict[str, Any]:
        """Do not overwrite edits made while OCR or translation was running."""
        with self._lock:
            try:
                current = self.get(state["id"])
            except KeyError as exc:
                raise ProjectChangedError("پروژه در حین پردازش حذف شده است؛ نتیجه ذخیره نشد.") from exc
            if current.get("updatedAt") != expected_updated_at:
                raise ProjectChangedError("پروژه در حین پردازش تغییر کرد؛ برای حفظ ویرایش‌ها نتیجه ذخیره نشد. دوباره تلاش کنید.")
            return self.save(state)

    def save_ocr_result(self, state: dict[str, Any], expected_updated_at: str, image_ids: list[str]) -> dict[str, Any]:
        # Keep preview uploads from racing between the version check and cleanup.
        with self._lock:
            self.save_if_unchanged(state, expected_updated_at)
            images_dir = project_root(state["id"]) / "images"
            for item in state["images"]:
                if item["id"] in image_ids:
                    (images_dir / f"{item['id']}-edited.png").unlink(missing_ok=True)
            return state

    def update_state(self, project_id: str, incoming: dict[str, Any], expected_updated_at: str | None = None) -> dict[str, Any]:
        """Merge UI state while keeping server-owned file metadata and paths safe."""
        with self._lock:
            current = self.get(project_id)
            if expected_updated_at and expected_updated_at != str(current.get("updatedAt") or ""):
                current_blocks = {str(item.get("id")): item.get("blocks", []) for item in current.get("images", []) if isinstance(item, dict)}
                stale_blocks = any(
                    isinstance(item, dict)
                    and "blocks" in item
                    and str(item.get("id", "")) in current_blocks
                    and item.get("blocks") != current_blocks[str(item.get("id", ""))]
                    for item in incoming.get("images", []) or []
                )
                if stale_blocks:
                    raise ProjectChangedError("این پنجره نسخهٔ قدیمی صفحه را دارد و ذخیره نشد تا OCR یا ترجمهٔ تازه بازنویسی نشود. پروژه را دوباره باز کنید؛ تغییرات این پنجره تا آن زمان در همین صفحه باقی می‌مانند.")
            current["name"] = str(incoming.get("name", current["name"]))[:120]
            if isinstance(incoming.get("settings"), dict):
                current["settings"] = incoming["settings"]
            existing = {item["id"]: item for item in current.get("images", [])}
            merged = []
            seen = set()
            for candidate in incoming.get("images", []):
                if not isinstance(candidate, dict):
                    continue
                image_id = str(candidate.get("id", ""))
                if image_id not in existing or image_id in seen:
                    continue
                seen.add(image_id)
                old = existing[image_id]
                item = dict(old)
                stale_blocks = _client_blocks_are_stale(old, candidate)
                for key in ("order", "selected", "groupId", "crop", "blocks", "pageMode", "approved", "watermark"):
                    if key in candidate:
                        if key == "blocks" and stale_blocks:
                            # The window has not seen the OCR run yet; its older
                            # boxes must not replace the recognized text.
                            continue
                        item[key] = bool(candidate[key]) if key == "approved" else candidate[key]
                edited_file = project_root(project_id) / "images" / f"{image_id}-edited.png"
                item["edited"] = bool(edited_file.is_file() and edited_file.stat().st_size > 0)
                merged.append(item)
            # Pages leave a project only through the explicit delete endpoint.
            # A window that is behind (a second tab, or a tab that stayed open
            # while another one imported pages) used to delete every page it
            # had not seen yet - the imported pages silently vanished from the
            # project while their files stayed on disk.
            for image_id, old in existing.items():
                if image_id not in seen:
                    merged.append(dict(old))
            current["images"] = merged
            return self.save(current)

    def _image_meta(self, project_id: str, image_id: str) -> dict[str, Any]:
        if not project_id.isascii() or not project_id.isalnum():
            raise KeyError(project_id)
        proj_json = project_root(project_id) / "project.json"
        try:
            st = proj_json.stat()
        except FileNotFoundError as exc:
            raise KeyError(project_id) from exc
        cached = self._image_meta_cache
        if cached is not None and cached[0] == project_id and cached[1] == st.st_mtime_ns and cached[2] == st.st_size:
            hit = cached[3].get(image_id)
            if hit is not None:
                return dict(hit)
            raise KeyError(image_id)
        state = self.get(project_id)
        meta_map = {
            str(img["id"]): {k: v for k, v in img.items() if k != "blocks"}
            for img in state.get("images", [])
            if isinstance(img, dict) and img.get("id")
        }
        self._image_meta_cache = (project_id, st.st_mtime_ns, st.st_size, meta_map)
        hit = meta_map.get(image_id)
        if hit is not None:
            return dict(hit)
        raise KeyError(image_id)

    def image(self, project_id: str, image_id: str) -> dict[str, Any]:
        for item in self.get(project_id).get("images", []):
            if item["id"] == image_id:
                return item
        raise KeyError(image_id)

    def image_path(self, project_id: str, image_id: str, edited: bool = False) -> Path:
        item = self._image_meta(project_id, image_id)
        images_dir = (project_root(project_id) / "images").resolve()
        name = f"{image_id}-edited.png" if edited else str(item.get("file", ""))
        path = (images_dir / name).resolve()
        # Project state is written by restore and by other code paths, so a
        # corrupted or hand-edited "file" value must never be able to reach a
        # file outside this project's images directory. Without this check a
        # value like "../../../secret.txt" resolved and was readable.
        if path.parent != images_dir or path.name != name:
            raise FileNotFoundError(path)
        if not path.is_file() or (edited and path.stat().st_size == 0):
            raise FileNotFoundError(path)
        return path

    def save_rendered(self, project_id: str, image_id: str, content: bytes) -> dict[str, Any]:
        if len(content) > 150 * 1024 * 1024:
            raise ValueError("حجم تصویر ویرایش‌شده بیش از حد مجاز است.")
        try:
            with Image.open(io.BytesIO(content)) as im:
                if (im.format or "").upper() != "PNG":
                    raise ValueError("تصویر ویرایش‌شده باید از نوع PNG باشد.")
                rendered_size = im.size
                im.verify()
        except ValueError:
            # پیام‌های ValueError خودِ ما فارسی‌اند و از اینجا عبور می‌کنند.
            raise
        except Exception as exc:
            # پیام خام PIL (مثل «Truncated File Read») لاتین است؛ کاربر فارسی می‌خواند.
            raise ValueError("تصویر ویرایش‌شدهٔ PNG ناقص یا خراب است؛ دوباره تصویر را رندر کنید.") from exc
        with self._lock:
            state = self.get(project_id)
            target_item = next((item for item in state.get("images", []) if item["id"] == image_id), None)
            if target_item is None:
                raise KeyError(image_id)
            if rendered_size != (target_item["width"], target_item["height"]):
                raise ValueError("اندازهٔ تصویر ویرایش‌شده با تصویر اصلی یکی نیست.")
            path = project_root(project_id) / "images" / f"{image_id}-edited.png"
            atomic_bytes(path, content)
            target_item["edited"] = True
            return self.save(state)

    def revert_rendered(self, project_id: str, image_id: str) -> dict[str, Any]:
        with self._lock:
            state = self.get(project_id)
            target_item = next((item for item in state.get("images", []) if item["id"] == image_id), None)
            if target_item is None:
                raise KeyError(image_id)
            (project_root(project_id) / "images" / f"{image_id}-edited.png").unlink(missing_ok=True)
            target_item["edited"] = False
            return self.save(state)

    @staticmethod
    def _normalize_and_validate_image_bytes(filename: str, content: bytes) -> tuple[bytes, str, int, int]:
        if len(content) > MAX_IMAGE_BYTES:
            raise ValueError(f"حجم تصویر «{filename}» بیش از حد مجاز است (حداکثر ۱۵۰ مگابایت).")
        try:
            with Image.open(io.BytesIO(content)) as im:
                raw_format = (im.format or "PNG").upper()
                image_format = "JPEG" if raw_format == "MPO" else raw_format
                width, height = im.size
                if width < 1 or height < 1 or width * height > 100_000_000:
                    raise ValueError(f"ابعاد تصویر «{filename}» معتبر نیست یا بیش از حد بزرگ است.")
                im.load()
                try:
                    orientation = int(im.getexif().get(0x0112, 1) or 1)
                except Exception:
                    orientation = 1
                if orientation in {2, 3, 4, 5, 6, 7, 8}:
                    transposed = ImageOps.exif_transpose(im)
                    try:
                        width, height = transposed.size
                        if width < 1 or height < 1 or width * height > 100_000_000:
                            raise ValueError(f"ابعاد تصویر «{filename}» پس از چرخش معتبر نیست یا بیش از حد بزرگ است.")
                        out = io.BytesIO()
                        save_fmt = image_format if image_format in {"JPEG", "PNG", "WEBP", "BMP", "GIF"} else "PNG"
                        exif_bytes = transposed.info.get("exif")
                        save_kwargs: dict[str, Any] = {}
                        if exif_bytes:
                            save_kwargs["exif"] = exif_bytes
                        if save_fmt == "JPEG":
                            rgb = transposed if transposed.mode in {"RGB", "L", "CMYK"} else transposed.convert("RGB")
                            try:
                                rgb.save(out, format="JPEG", quality=95, subsampling=0, **save_kwargs)
                            finally:
                                if rgb is not transposed:
                                    rgb.close()
                        elif save_fmt == "WEBP":
                            transposed.save(out, format="WEBP", quality=95, **save_kwargs)
                        else:
                            transposed.save(out, format=save_fmt, **save_kwargs)
                        content = out.getvalue()
                        image_format = save_fmt
                    finally:
                        if transposed is not im:
                            transposed.close()
        except (OSError, Image.DecompressionBombError) as exc:
            raise ValueError(f"تصویر «{filename}» خراب است یا قالب آن پشتیبانی نمی‌شود.") from exc
        if len(content) > 150 * 1024 * 1024:
            raise ValueError(f"حجم تصویر «{filename}» پس از چرخش بیش از حد مجاز است (حداکثر ۱۵۰ مگابایت).")
        return content, image_format, width, height

    @classmethod
    def _validate_image_bytes(cls, filename: str, content: bytes) -> tuple[str, int, int]:
        _, image_format, width, height = cls._normalize_and_validate_image_bytes(filename, content)
        return image_format, width, height

    def _commit_validated_image(
        self,
        state: dict[str, Any],
        filename: str,
        content: bytes,
        image_format: str,
        width: int,
        height: int,
    ) -> None:
        extension = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "BMP": ".bmp", "GIF": ".gif"}.get(image_format, ".png")
        known = {item["id"] for item in state["images"]}
        image_id, file_name, image_path = self._allocate_image_slot(state["id"], known, extension)
        try:
            image_path.write_bytes(content)
        except OSError:
            image_path.unlink(missing_ok=True)
            raise
        state["images"].append({
            "id": image_id,
            "name": Path(filename).name,
            "file": file_name,
            "width": width,
            "height": height,
            "format": image_format,
            "bytes": len(content),
            "order": self._next_order(state),
            "selected": True,
            "approved": False,
            "groupId": None,
            "crop": None,
            "blocks": [],
            "edited": False,
        })

    def import_files(
        self,
        project_id: str,
        files: list[tuple[str, bytes]],
        pdf_scale: float = DEFAULT_PDF_IMPORT_SCALE,
    ) -> dict[str, Any]:
        state = self.get(project_id)
        original_count = len(state["images"])
        try:
            for filename, _ in files:
                suffix = Path(filename).suffix.lower()
                if suffix != ".pdf" and suffix not in ALLOWED_IMAGES:
                    raise ValueError(f"قالب فایل «{filename}» پشتیبانی نمی‌شود؛ فقط تصویر یا PDF می‌توانید وارد کنید.")

            total_inputs = max(1, len(files))
            completed_inputs = 0
            image_batch: list[tuple[str, bytes]] = []

            def _flush_image_batch() -> None:
                nonlocal completed_inputs
                if not image_batch:
                    return
                if len(image_batch) == 1:
                    fn, raw = image_batch[0]
                    self._import_image(state, fn, raw)
                    completed_inputs += 1
                    emit(
                        f"آماده‌سازی تصویر {completed_inputs} از {total_inputs}: {Path(fn).name}",
                        progress=round(completed_inputs / total_inputs * 0.96, 4),
                    )
                else:
                    workers, _ = compute_worker_count(len(image_batch), per_worker_mb=120, max_cap=8)
                    for _, (fn, _raw), (norm_bytes, fmt, w, h) in iter_parallel_ordered(
                        image_batch,
                        lambda _i, pair: self._normalize_and_validate_image_bytes(pair[0], pair[1]),
                        max_workers=workers,
                    ):
                        self._commit_validated_image(state, fn, norm_bytes, fmt, w, h)
                        completed_inputs += 1
                        emit(
                            f"آماده‌سازی تصویر {completed_inputs} از {total_inputs}: {Path(fn).name}",
                            progress=round(completed_inputs / total_inputs * 0.96, 4),
                        )
                image_batch.clear()

            for filename, content in files:
                check_cancelled("ورود فایل به درخواست کاربر لغو شد.")
                suffix = Path(filename).suffix.lower()
                if suffix == ".pdf":
                    _flush_image_batch()
                    p_lo = completed_inputs / total_inputs * 0.96
                    p_hi = (completed_inputs + 1) / total_inputs * 0.96
                    self._import_pdf(state, filename, content, pdf_scale, progress_span=(p_lo, p_hi))
                    completed_inputs += 1
                else:
                    image_batch.append((filename, content))
            _flush_image_batch()
            check_cancelled("ورود فایل به درخواست کاربر لغو شد.")

            # Import adds fresh IDs and never changes existing images. Merge
            # those additions into the latest project under the same lock so
            # unrelated edits do not discard a long PDF import.
            with self._lock:
                try:
                    current = self.get(project_id)
                except KeyError as exc:
                    raise ProjectChangedError("پروژه هنگام ورود فایل حذف شد؛ نتیجه ذخیره نشد.") from exc
                existing = {item['id'] for item in current['images']}
                additions = state['images'][original_count:]
                if any(item['id'] in existing for item in additions):
                    raise ProjectChangedError("شناسهٔ تصویر واردشده تکراری است؛ فایل‌ها افزوده نشدند.")
                for item in additions:
                    item['order'] = self._next_order(current)
                    current['images'].append(item)
                return self.save(current)
        except Exception:
            # A failed batch must not leave orphan images (including PDF pages).
            for item in state["images"][original_count:]:
                (project_root(project_id) / "images" / item["file"]).unlink(missing_ok=True)
            raise

    def _next_order(self, state: dict[str, Any]) -> int:
        return max((int(item.get("order", 0)) for item in state["images"]), default=-1) + 1

    def _allocate_image_slot(self, project_id: str, known: set[str], extension: str) -> tuple[str, str, Path]:
        images_dir = project_root(project_id) / "images"
        images_dir.mkdir(parents=True, exist_ok=True)
        for _ in range(100):
            image_id = new_id()
            file_name = f"{image_id}{extension}"
            image_path = images_dir / file_name
            if image_id not in known and not any(images_dir.glob(f"{image_id}.*")):
                known.add(image_id)
                return image_id, file_name, image_path
        raise ValueError("شناسهٔ یکتا برای تصویر ساخته نشد؛ دوباره تلاش کنید.")

    @staticmethod
    def _compute_pdf_page_scales(page: Any, base_scale: float) -> tuple[float, float]:
        """Compute lossless per-axis render scales for a PDF page.

        - Pure full-page raster pages (comics, scans, exported image PDFs) render at exact 1:1
          native embedded pixel dimensions so round-trip import -> export has zero pixel loss.
        - Vector / text / hybrid pages render at `base_scale` (default 4.0x = 288 DPI) or higher
          if an embedded figure on the page has even finer native pixel density.
        """
        rect = page.rect
        rw = max(float(rect.width), 1.0)
        rh = max(float(rect.height), 1.0)
        rot90 = (int(getattr(page, "rotation", 0) or 0) % 180) == 90

        valid_imgs: list[tuple[float, float, float, int, int]] = []
        try:
            raw_infos = page.get_image_info() or []
        except Exception:
            raw_infos = []

        page_area = rw * rh
        for info in raw_infos:
            bbox = info.get("bbox")
            if not bbox or len(bbox) < 4:
                continue
            bw = abs(float(bbox[2]) - float(bbox[0]))
            bh = abs(float(bbox[3]) - float(bbox[1]))
            iw = int(info.get("width") or 0)
            ih = int(info.get("height") or 0)
            if bw < 4.0 or bh < 4.0 or iw < 8 or ih < 8:
                continue
            tr = info.get("transform") or (bw, 0.0, 0.0, bh, 0.0, 0.0)
            if len(tr) >= 4 and abs(float(tr[1])) > abs(float(tr[0])) and abs(float(tr[2])) > abs(float(tr[3])):
                unrot_sx, unrot_sy = ih / bw, iw / bh
            else:
                unrot_sx, unrot_sy = iw / bw, ih / bh
            img_sx, img_sy = (unrot_sy, unrot_sx) if rot90 else (unrot_sx, unrot_sy)
            area_ratio = (bw * bh) / max(1.0, page_area)
            valid_imgs.append((img_sx, img_sy, area_ratio, iw, ih))

        has_vector_text = False
        has_drawings = False
        if len(valid_imgs) == 1 and valid_imgs[0][2] >= 0.90 and valid_imgs[0][3] >= 64 and valid_imgs[0][4] >= 64:
            try:
                has_vector_text = bool(page.get_text("text").strip())
                if not has_vector_text:
                    has_drawings = bool(page.get_drawings())
            except Exception:
                has_vector_text = True

        if len(valid_imgs) == 1 and valid_imgs[0][2] >= 0.90 and valid_imgs[0][3] >= 64 and valid_imgs[0][4] >= 64 and not has_vector_text and not has_drawings:
            sx, sy = valid_imgs[0][0], valid_imgs[0][1]
        else:
            max_embedded = max((max(ix, iy) for ix, iy, _, _, _ in valid_imgs), default=0.0)
            uniform = max(float(base_scale), max_embedded)
            sx = sy = uniform

        cap = min(
            1.0,
            MAX_PDF_RENDER_SIDE_PX / max(rw * sx, 1.0),
            MAX_PDF_RENDER_SIDE_PX / max(rh * sy, 1.0),
            math.sqrt(MAX_PDF_RENDER_PIXELS / max((rw * sx) * (rh * sy), 1.0)),
        )
        sx = max(0.1, sx * cap)
        sy = max(0.1, sy * cap)
        return sx, sy

    def _import_pdf(
        self,
        state: dict[str, Any],
        filename: str,
        content: bytes,
        scale: float,
        *,
        progress_span: tuple[float, float] = (0.0, 0.96),
    ) -> None:
        if len(content) > MAX_PDF_BYTES:
            raise ValueError("حجم فایل PDF بیش از حد مجاز است.")
        import pymupdf as fitz

        stem = Path(filename).stem
        scale = max(1.0, min(8.5, float(scale)))
        try:
            opened_check_doc = fitz.open(stream=content, filetype="pdf")
        except Exception as exc:
            # پیام خام PyMuPDF (مثل Failed to open stream) لاتین است؛ کاربر باید فارسی بخواند.
            raise ValueError(f"فایل PDF «{stem}» خراب است یا قالب آن پشتیبانی نمی‌شود.") from exc
        with opened_check_doc as check_doc:
            if check_doc.needs_pass:
                raise ValueError("فایل PDF رمزگذاری‌شده پشتیبانی نمی‌شود.")
            page_count = len(check_doc)
            if page_count > 1000:
                raise ValueError("تعداد صفحه‌های فایل PDF بیش از حد مجاز است.")

        if page_count == 0:
            return

        project_id = state["id"]
        known = {item["id"] for item in state["images"]}
        slots = [self._allocate_image_slot(project_id, known, ".png") for _ in range(page_count)]
        workers, _ = compute_worker_count(page_count, per_worker_mb=240, max_cap=6)

        tls = threading.local()
        opened_docs: list[fitz.Document] = []
        docs_lock = threading.Lock()

        def _get_thread_doc() -> fitz.Document:
            doc = getattr(tls, "doc", None)
            if doc is None:
                doc = fitz.open(stream=content, filetype="pdf")
                tls.doc = doc
                with docs_lock:
                    opened_docs.append(doc)
            return doc

        def _render_one_page(_idx: int, page_index: int) -> dict[str, Any]:
            image_id, file_name, image_path = slots[page_index]
            try:
                doc = _get_thread_doc()
                page = doc[page_index]
                scale_x, scale_y = self._compute_pdf_page_scales(page, scale)
                pix = page.get_pixmap(matrix=fitz.Matrix(scale_x, scale_y), alpha=False)
            except Exception as exc:
                # خطاهای خام PyMuPDF لاتین‌اند؛ کاربر باید صفحهٔ آسیب‌دیده را فارسی بخواند.
                raise ValueError(f"خواندن صفحهٔ {page_index + 1} از فایل PDF «{stem}» ممکن نشد؛ فایل آسیب‌دیده است.") from exc
            width, height = int(pix.width), int(pix.height)
            if width < 1 or height < 1 or width * height > 100_000_000:
                del pix
                raise ValueError(f"ابعاد صفحهٔ {page_index + 1} از فایل «{stem}» معتبر نیست یا بیش از حد بزرگ است.")
            png = pix.tobytes("png")
            byte_len = len(png)
            del pix
            try:
                image_path.write_bytes(png)
            except OSError:
                image_path.unlink(missing_ok=True)
                raise
            finally:
                del png
            return {
                "id": image_id,
                "name": f"{stem} — صفحهٔ {page_index + 1}.png",
                "file": file_name,
                "width": width,
                "height": height,
                "format": "PNG",
                "bytes": byte_len,
                "selected": True,
                "approved": False,
                "groupId": None,
                "crop": None,
                "blocks": [],
                "edited": False,
            }

        written_paths: list[Path] = []
        p_lo, p_hi = progress_span
        try:
            for step_idx, page_idx, entry in iter_parallel_ordered(list(range(page_count)), _render_one_page, max_workers=workers):
                written_paths.append(slots[page_idx][2])
                entry["order"] = self._next_order(state)
                state["images"].append(entry)
                done_pages = step_idx + 1
                emit(
                    f"تبدیل صفحهٔ {done_pages} از {page_count} فایل PDF ({Path(filename).name})…",
                    progress=round(p_lo + (p_hi - p_lo) * (done_pages / max(1, page_count)), 4),
                )
                if done_pages % 16 == 0:
                    trim_process_memory()
        except Exception:
            for _, _, slot_path in slots:
                slot_path.unlink(missing_ok=True)
            raise
        finally:
            for doc in opened_docs:
                try:
                    doc.close()
                except Exception:
                    pass
            trim_process_memory()

    def _import_image(self, state: dict[str, Any], filename: str, content: bytes) -> None:
        norm_bytes, image_format, width, height = self._normalize_and_validate_image_bytes(filename, content)
        self._commit_validated_image(state, filename, norm_bytes, image_format, width, height)

    def duplicate(self, project_id: str, image_ids: list[str]) -> dict[str, Any]:
        with self._lock:
            state = self.get(project_id)
            originals = {item["id"]: item for item in state["images"]}
            used_ids = set(originals)
            additions: dict[str, dict[str, Any]] = {}
            for image_id in image_ids:
                if image_id not in originals or image_id in additions:
                    continue
                old = originals[image_id]
                new = json.loads(json.dumps(old))
                candidate_id = new_id()
                while candidate_id in used_ids:
                    candidate_id = new_id()
                used_ids.add(candidate_id)
                new["id"] = candidate_id
                new["name"] = f"کپی — {old['name']}"
                new["file"] = f"{new['id']}{Path(old['file']).suffix}"
                # A copy starts independent, rather than silently enlarging the original group.
                new["groupId"] = None
                new["approved"] = False
                shutil.copyfile(project_root(project_id) / "images" / old["file"], project_root(project_id) / "images" / new["file"])
                old_edited = project_root(project_id) / "images" / f"{old['id']}-edited.png"
                has_edited = bool(old.get("edited") is not False and old_edited.is_file() and old_edited.stat().st_size > 0)
                if has_edited:
                    shutil.copyfile(old_edited, project_root(project_id) / "images" / f"{new['id']}-edited.png")
                new["edited"] = has_edited
                additions[image_id] = new
            merged = []
            for item in state["images"]:
                merged.append(item)
                if item["id"] in additions:
                    merged.append(additions[item["id"]])
            for index, item in enumerate(merged):
                item["order"] = index
            state["images"] = merged
            return self.save(state)

    def delete(self, project_id: str, image_ids: list[str]) -> dict[str, Any]:
        with self._lock:
            state = self.get(project_id)
            ids = set(image_ids)
            removed = [item for item in state["images"] if item["id"] in ids]
            state["images"] = [item for item in state["images"] if item["id"] not in ids]
            # Commit metadata before deleting files so a failed save leaves the project usable.
            self.save(state)
            # Resolve only actual project members; untrusted IDs must never be glob patterns.
            for item in removed:
                images_dir = project_root(project_id) / "images"
                (images_dir / item["file"]).unlink(missing_ok=True)
                (images_dir / f"{item['id']}-edited.png").unlink(missing_ok=True)
            return state

    def delete_project(self, project_id: str) -> None:
        with self._lock:
            self.get(project_id)  # validates the id and prevents deleting an arbitrary path
            if self._image_meta_cache is not None and self._image_meta_cache[0] == project_id:
                self._image_meta_cache = None
            shutil.rmtree(project_root(project_id))
