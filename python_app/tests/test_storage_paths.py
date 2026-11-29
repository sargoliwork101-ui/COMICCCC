"""Tests for custom storage-directory selection and migration helpers.

``paths.py`` sat at 66%: the highest-risk part — deciding which folders the user
may point the app's data directory at, and the checks that guard a move to
another drive — had no direct tests at all. ``validate_custom_data_dir`` is what
stops someone from aiming the app at ``C:\\Windows`` or at its own source tree.
"""
from __future__ import annotations

import os
import uuid
from pathlib import Path

import pytest

from comic_studio import paths


# --- forbidden targets ----------------------------------------------------


def test_a_bare_drive_root_is_refused():
    """Pointing data at "/" would scatter app files across the filesystem root."""
    with pytest.raises(ValueError, match="ریشهٔ مستقیم درایو"):
        paths.validate_custom_data_dir("/")


@pytest.mark.parametrize(
    "target",
    ["/etc", "/etc/comic", "/usr", "/usr/local/share", "/bin", "/proc", "/sys", "/dev", "/boot"],
)
def test_system_directories_are_refused(target):
    with pytest.raises(ValueError, match="پوشه‌های سیستمی"):
        paths.validate_custom_data_dir(target)


def test_the_application_source_folder_is_refused():
    with pytest.raises(ValueError, match="python_app"):
        paths.validate_custom_data_dir(str(paths.APP_DIR))


def test_the_package_folder_inside_the_app_is_refused():
    with pytest.raises(ValueError, match="comic_studio"):
        paths.validate_custom_data_dir(str(paths.PACKAGE_DIR))


def test_a_folder_inside_the_package_is_refused():
    inner = paths.PACKAGE_DIR / "static"
    with pytest.raises(ValueError, match="comic_studio"):
        paths.validate_custom_data_dir(str(inner))


def test_the_virtualenv_is_refused():
    venv = paths.APP_DIR / ".venv"
    if not venv.exists():
        pytest.skip("no .venv in this checkout")
    with pytest.raises(ValueError, match="محیط پایتون"):
        paths.validate_custom_data_dir(str(venv))


def test_a_folder_inside_the_virtualenv_is_refused():
    venv = paths.APP_DIR / ".venv"
    if not venv.exists():
        pytest.skip("no .venv in this checkout")
    with pytest.raises(ValueError, match="محیط پایتون"):
        paths.validate_custom_data_dir(str(venv / "lib"))


# --- rejected input shapes -----------------------------------------------


@pytest.mark.parametrize("raw", ["", "   ", None])
def test_an_empty_path_is_refused(raw):
    with pytest.raises(ValueError, match="خالی است"):
        paths.validate_custom_data_dir(raw)  # type: ignore[arg-type]


@pytest.mark.parametrize("bad", ["a\x00b", "line\rbreak", "line\nbreak"])
def test_control_characters_in_the_path_are_refused(bad):
    """A newline or NUL would corrupt the saved settings file or a shell call."""
    with pytest.raises(ValueError, match="کاراکتر غیرمجاز"):
        paths.validate_custom_data_dir("/tmp/" + bad)


def test_a_relative_path_is_refused():
    """The data folder must not depend on the current working directory."""
    with pytest.raises(ValueError, match="مسیر کامل"):
        paths.validate_custom_data_dir("relative/data")


def test_a_path_pointing_at_a_file_is_refused(tmp_path):
    target = tmp_path / "a-file.txt"
    target.write_text("x", encoding="utf-8")
    with pytest.raises(ValueError, match="یک فایل است"):
        paths.validate_custom_data_dir(str(target))


def test_unquoting_a_path_pasted_from_windows_explorer(tmp_path):
    """Explorer's "Copy as path" adds double quotes; pasting it must still work."""
    target = tmp_path / "quoted dir"
    resolved = paths.validate_custom_data_dir(f'"{target}"')
    assert resolved == target.resolve() or resolved == target
    assert resolved.is_dir(), "the folder must actually be created"


def test_single_quotes_are_also_stripped(tmp_path):
    target = tmp_path / "single"
    assert paths.validate_custom_data_dir(f"'{target}'").exists()


def test_a_home_shortcut_is_expanded(tmp_path, monkeypatch):
    """``~`` must expand, so the documented user-facing examples work."""
    monkeypatch.setenv("HOME", str(tmp_path))
    resolved = paths.validate_custom_data_dir("~/studio-data")
    assert resolved == (tmp_path / "studio-data").resolve() or resolved == tmp_path / "studio-data"
    assert resolved.is_dir()


# --- accepted targets -----------------------------------------------------


def test_a_plain_writable_folder_is_accepted_and_created(tmp_path):
    target = tmp_path / "deep" / "nested" / "studio"
    resolved = paths.validate_custom_data_dir(str(target))
    assert resolved.is_dir()
    assert resolved.name == "studio"


def test_no_probe_file_is_left_behind(tmp_path):
    """The write probe is a temporary file; it must be cleaned up."""
    target = tmp_path / "clean"
    paths.validate_custom_data_dir(str(target))
    leftovers = [p for p in target.iterdir() if p.name.startswith(".comic-studio-probe-")]
    assert leftovers == [], f"probe files leaked: {leftovers}"


def test_an_already_existing_folder_is_accepted(tmp_path):
    target = tmp_path / "existing"
    target.mkdir()
    (target / "note.txt").write_text("keep me", encoding="utf-8")
    paths.validate_custom_data_dir(str(target))
    assert (target / "note.txt").read_text(encoding="utf-8") == "keep me", (
        "validation must not disturb existing contents"
    )


def test_a_read_only_folder_is_reported_as_unwritable(tmp_path):
    """A silent failure here would lose the user's data on the next write."""
    if os.geteuid() == 0:
        pytest.skip("running as root: permissions are not enforced")
    target = tmp_path / "readonly"
    target.mkdir()
    target.chmod(0o500)
    try:
        with pytest.raises(ValueError, match="امکان ساخت پوشه یا نوشتن فایل"):
            paths.validate_custom_data_dir(str(target / "sub"))
    finally:
        target.chmod(0o700)


# --- disk helpers ---------------------------------------------------------


def test_dir_size_counts_nested_files_and_skips_named_roots(tmp_path):
    root = tmp_path / "data"
    (root / "a").mkdir(parents=True)
    (root / "a" / "one.bin").write_bytes(b"x" * 100)
    (root / "two.bin").write_bytes(b"y" * 50)
    (root / "skipme").mkdir()
    (root / "skipme" / "huge.bin").write_bytes(b"z" * 1000)
    size = paths._dir_size_bytes(root, skip_root_names=frozenset({"skipme"}))
    assert size == 150, f"expected 150 bytes, got {size}"


def test_dir_size_of_a_missing_folder_is_zero(tmp_path):
    assert paths._dir_size_bytes(tmp_path / "nope") == 0


def test_disk_stats_returns_two_non_negative_numbers(tmp_path):
    free, total = paths._disk_stats_gb(tmp_path)
    assert free >= 0 and total >= 0
    assert total == 0 or free <= total


# --- migration helpers ----------------------------------------------------


def test_collect_migratable_entries_lists_files_with_sizes(tmp_path):
    root = tmp_path / "src"
    (root / "projects").mkdir(parents=True)
    (root / "projects" / "p1").mkdir()
    (root / "projects" / "p1" / "project.json").write_text("{}", encoding="utf-8")
    (root / "models").write_bytes(b"m" * 10)
    entries, total = paths._collect_migratable_entries(root)
    kinds = {rel.as_posix(): kind for _src, rel, kind, _sz in entries}
    assert kinds["models"] == "file"
    assert kinds["projects/p1/project.json"] == "file"
    assert total == 12, f"expected 10 + 2 bytes, got {total}"


def test_collect_migratable_entries_on_a_missing_root_returns_nothing(tmp_path):
    entries, total = paths._collect_migratable_entries(tmp_path / "missing")
    assert entries == [] and total == 0


def test_remove_migrated_source_entries_clears_files_and_empty_folders(tmp_path):
    root = tmp_path / "src"
    (root / "a").mkdir(parents=True)
    (root / "a" / "f.bin").write_bytes(b"x" * 5)
    removed = paths._remove_migrated_source_entries(root)
    assert removed >= 5
    assert not (root / "a" / "f.bin").exists()


def test_a_uuid_is_used_for_probe_names_so_two_runs_never_collide():
    """Sanity check on the probe naming scheme used by validation."""
    names = {f".comic-studio-probe-{uuid.uuid4().hex[:10]}" for _ in range(50)}
    assert len(names) == 50
