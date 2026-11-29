"""Focused tests for ruled-table detection (``table_ocr``).

The module had no dedicated test file: it was only exercised indirectly through
``test_ocr.py``, which left the rule/separator helpers and the fallback paths at
~75% coverage. These tests build real synthetic table images so the behaviour is
measured rather than mocked away.
"""
from __future__ import annotations

import pytest

cv2 = pytest.importorskip("cv2")
np = pytest.importorskip("numpy")
pytest.importorskip("PIL.ImageDraw")
from PIL import Image, ImageDraw

from comic_studio import table_ocr
from comic_studio.table_ocr import (
    TableRegion,
    _bands_from_separators,
    _infer_column_separators,
    _ink_mask,
    _text_row_bands,
    detect_table_regions,
)


def ruled_table(rows=4, cols=3, *, width=900, height=700, rule=3):
    """Draw a clean ruled table with ink text blobs in every cell."""
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    left, top = 60, 80
    right, bottom = width - 60, height - 80
    row_h = (bottom - top) // rows
    col_w = (right - left) // cols
    for r in range(rows + 1):
        y = top + r * row_h
        draw.rectangle((left, y, right, y + rule - 1), fill="black")
    for c in range(cols + 1):
        x = left + c * col_w
        draw.rectangle((x, top, x + rule - 1, bottom), fill="black")
    for r in range(rows):
        for c in range(cols):
            x = left + c * col_w + 12
            y = top + r * row_h + row_h // 2 - 6
            draw.rectangle((x, y, x + col_w // 2, y + 12), fill="black")
    return image


def test_detects_a_ruled_table_and_splits_it_into_a_grid():
    with ruled_table() as image:
        regions = detect_table_regions(image)
    assert regions, "a plainly ruled table must be detected"
    region = regions[0]
    assert region.source == "h-rules"
    assert len(region.row_bands) >= 2
    assert 2 <= len(region.col_bands) <= table_ocr.MAX_COLUMNS
    # Rows and columns must tile the region without overlapping.
    for bands in (region.row_bands, region.col_bands):
        for (a0, a1), (b0, b1) in zip(bands, bands[1:]):
            assert a1 <= b0
        assert bands[0][0] and bands[-1][1]


def test_blank_page_yields_no_table():
    """False positives here would shred ordinary comic pages into cells."""
    with Image.new("RGB", (900, 700), "white") as image:
        assert detect_table_regions(image) == []


def test_tiny_image_is_rejected_before_any_processing():
    with Image.new("RGB", (80, 80), "white") as image:
        assert detect_table_regions(image) == []


def test_unreadable_image_returns_empty_instead_of_raising():
    """Detection is best effort: a broken page must not break the whole OCR run."""
    assert detect_table_regions(None) == []
    assert detect_table_regions("not an image") == []


def test_missing_opencv_degrades_to_no_tables(monkeypatch):
    """Without OpenCV the rest of OCR must still work."""
    monkeypatch.setitem(__import__("sys").modules, "cv2", None)
    with Image.new("RGB", (900, 700), "white") as image:
        assert detect_table_regions(image) == []


def test_duplicate_nested_detections_are_collapsed():
    """The same table found twice must be reported once, not twice.

    A full grid produces both long horizontal rules and long vertical rules, so
    both detection branches describe the same rectangle. The filter must keep a
    single region instead of exporting the table twice.
    """
    with ruled_table() as image:           # full grid: both rule directions
        regions = detect_table_regions(image)
    assert regions, "the grid must be detected at all"
    kept = regions[0]
    for other in regions[1:]:
        nested = (other.x0 >= kept.x0 - 4 and other.x1 <= kept.x1 + 4
                  and other.y0 >= kept.y0 - 4 and other.y1 <= kept.y1 + 4)
        assert not nested, f"nested duplicate survived: {other}"
    # No region may overlap another by more than half its own area.
    for i, a in enumerate(regions):
        for b in regions[i + 1:]:
            ix = max(0, min(a.x1, b.x1) - max(a.x0, b.x0))
            iy = max(0, min(a.y1, b.y1) - max(a.y0, b.y0))
            assert ix * iy == 0 or ix * iy <= 0.5 * (a.x1 - a.x0) * (a.y1 - a.y0)


def test_two_side_by_side_tables_are_kept_apart():
    """Tables that do not overlap horizontally must stay two regions.

    _group_rules only joins rules that overlap strongly on the other axis, so
    two neighbouring tables (different columns of the page) must not merge.
    """
    image = Image.new("RGB", (1200, 700), "white")
    draw = ImageDraw.Draw(image)
    for left, right in ((40, 560), (640, 1160)):
        for r in range(4):
            y = 80 + r * 120
            draw.rectangle((left, y, right, y + 2), fill="black")
        for c in range(3):
            x = left + c * 170
            draw.rectangle((x, 80, x + 2, 560), fill="black")
    try:
        regions = detect_table_regions(image)
    finally:
        image.close()
    assert len(regions) >= 2, f"side-by-side tables merged: {regions}"
    # Their horizontal spans must not overlap.
    ordered = sorted(regions, key=lambda r: r.x0)
    for a, b in zip(ordered, ordered[1:]):
        assert b.x0 >= a.x1 - 4, "side-by-side regions must not overlap horizontally"


def test_far_apart_tables_on_a_tall_page_stay_separate():
    """A gap larger than 35% of the page height starts a new table group."""
    image = Image.new("RGB", (900, 2000), "white")
    draw = ImageDraw.Draw(image)
    for top in (60, 1500):
        for r in range(4):
            y = top + r * 60
            draw.rectangle((60, y, 840, y + 2), fill="black")
        for c in range(3):
            x = 60 + c * 260
            draw.rectangle((x, top, x + 2, top + 180), fill="black")
    try:
        regions = detect_table_regions(image)
    finally:
        image.close()
    assert len(regions) >= 2, f"a 1200px gap must split the tables: {regions}"


# --- whitespace-gutter fallback ------------------------------------------


def test_column_separator_is_found_in_a_clear_whitespace_gutter():
    """No vertical rule: a >=4px empty gutter between inked columns splits them."""
    ink = np.zeros((120, 300), dtype=np.uint8)
    ink[:, 20:120] = 255          # left column of ink
    ink[:, 150:260] = 255         # right column of ink
    separators = _infer_column_separators(ink, 0, 0, 300, 120, [(10, 110)])
    assert separators, "the empty gutter must be reported as a separator"
    assert 120 < separators[0] < 150


def test_gutter_narrower_than_four_pixels_is_not_a_separator():
    """A three-pixel gap is letter spacing, not a column boundary."""
    ink = np.zeros((120, 300), dtype=np.uint8)
    ink[:, 20:148] = 255
    ink[:, 151:280] = 255
    assert _infer_column_separators(ink, 0, 0, 300, 120, [(10, 110)]) == []


def test_separator_never_lands_on_the_outer_edge():
    """Leading/trailing whitespace must not create empty outer columns."""
    ink = np.zeros((120, 300), dtype=np.uint8)
    ink[:, 100:200] = 255         # one inked block, whitespace on both sides
    assert _infer_column_separators(ink, 0, 0, 300, 120, [(10, 110)]) == []


def test_blank_region_has_no_separators():
    ink = np.zeros((120, 300), dtype=np.uint8)
    assert _infer_column_separators(ink, 0, 0, 300, 120, []) == []


def test_empty_subregion_returns_no_separators():
    ink = np.zeros((120, 300), dtype=np.uint8)
    assert _infer_column_separators(ink, 300, 0, 300, 120, []) == []


def test_rows_outside_the_region_are_tolerated():
    """Row bands given in page coordinates may exceed the region slice."""
    ink = np.zeros((120, 300), dtype=np.uint8)
    ink[:, 20:120] = 255
    ink[:, 150:260] = 255
    separators = _infer_column_separators(ink, 0, 0, 300, 120, [(-50, 500)])
    assert separators, "clamped row bands must still mask the whole region"


# --- band building --------------------------------------------------------


def test_bands_from_separators_tiles_the_span():
    assert _bands_from_separators(0, 100, [40, 70]) == [(0, 40), (40, 70), (70, 100)]


def test_bands_from_separators_ignores_out_of_range_and_duplicate_edges():
    assert _bands_from_separators(0, 100, [-10, 0, 50, 50, 100, 150]) == [(0, 50), (50, 100)]


def test_bands_from_separators_drops_bands_narrower_than_eight_pixels():
    """A sliver band between two close separators is a rule artefact, not a column."""
    # 40..43 is only 3px wide, so it is dropped; the two wide sides survive.
    assert _bands_from_separators(0, 100, [40, 43]) == [(0, 40), (43, 100)]
    # A lone separator still splits the span into two readable bands.
    assert _bands_from_separators(0, 100, [47]) == [(0, 47), (47, 100)]


def test_bands_from_separators_with_no_separators_is_one_band():
    assert _bands_from_separators(10, 90, []) == [(10, 90)]


# --- helpers --------------------------------------------------------------


def test_ink_mask_marks_dark_pixels_and_keeps_size():
    rgb = np.full((80, 120, 3), 255, dtype=np.uint8)
    rgb[30:40, 40:70] = 0
    mask = _ink_mask(rgb)
    assert mask.shape == (80, 120)
    assert mask[35, 50] == 255, "a solid black block must read as ink"
    assert mask[0, 0] == 0, "plain white paper must not read as ink"


def test_text_row_bands_find_separate_lines_of_ink():
    ink = np.zeros((200, 300), dtype=np.uint8)
    ink[20:40, 20:280] = 255      # line one
    ink[120:140, 20:280] = 255    # line two
    bands = _text_row_bands(ink, 0, 0, 300, 200)
    assert len(bands) == 2
    assert bands[0][0] < 40 and bands[1][0] > 100


def test_text_row_bands_are_empty_for_a_blank_region():
    assert _text_row_bands(np.zeros((200, 300), dtype=np.uint8), 0, 0, 300, 200) == []


# --- Known limitation (documented, not silently ignored) -------------------

@pytest.mark.xfail(
    strict=True,
    reason="Whitespace-gutter fallback uses a fixed 4px minimum, but ordinary "
           "word spaces are 8-14px, so a rule-less 3-column table splits into 6. "
           "Detected by these tests on 4.90; fixing it changes OCR output for "
           "every rule-less table and needs the user's explicit approval.",
)
def test_ruleless_table_does_not_split_on_ordinary_word_spaces():
    """A table without vertical rules must not split cells at word spaces.

    Two words in one cell are separated by ~12px, which is wider than the 4px
    gutter minimum, so the fallback currently treats every word space as a
    column boundary. Vertical rules (the common case) are unaffected because
    they take priority over the fallback.
    """
    image = Image.new("RGB", (900, 700), "white")
    draw = ImageDraw.Draw(image)
    for r in range(5):
        y = 80 + r * 110
        draw.rectangle((60, y, 840, y + 2), fill="black")   # horizontal rules only
    for r in range(4):
        y = 80 + r * 110 + 30
        for cell_x in (90, 380, 670):                       # three real columns
            draw.rectangle((cell_x, y, cell_x + 80, y + 28), fill="black")
            draw.rectangle((cell_x + 92, y, cell_x + 180, y + 28), fill="black")
    try:
        regions = detect_table_regions(image)
    finally:
        image.close()
    assert regions, "the ruled rows must still be detected"
    assert len(regions[0].col_bands) == 3, (
        f"expected 3 real columns, got {len(regions[0].col_bands)}: "
        f"{regions[0].col_bands}"
    )
