"""نگهبان «شناسه‌های عناصر» در رابط Studio.

چرا: اگر شناسهٔ یک دکمه در HTML عوض شود و کد همچنان `$('id')` قدیمی را صدا بزند،
هیچ خطایی دیده نمی‌شود — دکمه فقط بی‌صدا از کار می‌افتد. این تست همهٔ شناسه‌هایی را که
`app.js` صدا می‌زند جمع می‌کند و مطمئن می‌شود هر کدام یا در `index.html` هست، یا خودِ
جاوااسکریپت آن را می‌سازد، یا در فهرست مجازِ زیر با دلیل ثبت شده است.
"""
from __future__ import annotations

import re
from pathlib import Path

STATIC = Path(__file__).resolve().parents[1] / "comic_studio" / "static"

# شناسه‌های بازمانده از نسخه‌های قدیمی: دکمه‌هایشان عمداً حذف شده‌اند و شنونده‌ها
# فقط برای اینکه صفحهٔ کش‌شدهٔ قدیمی خطا ندهد نگه داشته شده‌اند (با ?. محافظت می‌شوند).
LEGACY_ONLY_IDS = {
    "editorApply": "دکمهٔ «اعمال ویرایش» در ۵.۰۲ حذف شد؛ ذخیره از نوار بالا/Ctrl+Enter",
    "inlineEditorApply": "دکمهٔ «پایان ویرایش کادر» حذف شد؛ شنونده برای کش قدیمی مانده",
}

DYNAMIC_ID_PATTERNS = (
    re.compile(r"""\.id\s*=\s*['"]([\w-]+)['"]"""),
    re.compile(r"""setAttribute\(\s*['"]id['"]\s*,\s*['"]([\w-]+)['"]"""),
    re.compile(r"""id=["']([\w-]+)["']"""),
)


def _ids_referenced_by_scripts() -> set[str]:
    text = (STATIC / "app.js").read_text(encoding="utf-8")
    return set(re.findall(r"""\$\('([\w-]+)'\)""", text))


def _ids_in_markup() -> set[str]:
    found: set[str] = set()
    for page in STATIC.glob("*.html"):
        found |= set(re.findall(r"""id=["']([\w-]+)["']""", page.read_text(encoding="utf-8")))
    return found


def _ids_created_by_scripts() -> set[str]:
    found: set[str] = set()
    for script in STATIC.glob("*.js"):
        text = script.read_text(encoding="utf-8")
        for pattern in DYNAMIC_ID_PATTERNS:
            found |= set(pattern.findall(text))
    return found


def test_referenced_element_ids_exist_or_are_documented_legacy() -> None:
    referenced = _ids_referenced_by_scripts()
    assert len(referenced) > 300, "اسکن شناسه‌ها ظاهراً چیزی پیدا نکرده است"

    missing = referenced - _ids_in_markup() - _ids_created_by_scripts()
    unexpected = sorted(missing - set(LEGACY_ONLY_IDS))
    assert not unexpected, (
        "این شناسه‌ها در HTML یا کد ساخته نمی‌شوند و در فهرست مجاز هم نیستند: "
        + ", ".join(unexpected)
    )

    # فهرست مجاز نباید بماند و بی‌استفاده شود؛ اگر کد دیگر صدا نمی‌زند، پاکش کن.
    stale = sorted(set(LEGACY_ONLY_IDS) - referenced - _ids_in_markup() - _ids_created_by_scripts())
    assert not stale, f"این شناسه‌های قدیمی دیگر هیچ‌جا استفاده نمی‌شوند: {', '.join(stale)}"


def test_legacy_buttons_stay_removed_from_markup() -> None:
    """دو دکمهٔ حذف‌شده نباید دوباره در HTML ظاهر شوند و کد را دوگانه کنند."""
    markup = _ids_in_markup()
    for legacy_id in LEGACY_ONLY_IDS:
        assert legacy_id not in markup
