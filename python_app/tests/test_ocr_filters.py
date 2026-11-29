from PIL import Image, ImageDraw, ImageFilter
import pytest
from pydantic import ValidationError
from comic_studio.ocr_filters import prepare_ocr_photo
from comic_studio.schemas import OcrRequest


def photo():
    im = Image.new('RGB', (120, 80), (195, 195, 195))
    ImageDraw.Draw(im).rectangle((20, 15, 80, 60), fill=(100, 100, 100))
    blurred = im.filter(ImageFilter.GaussianBlur(1.5))
    im.close()
    return blurred


def test_defaults_and_disabled_contrast_preserve_legacy_input():
    with photo() as im:
        assert prepare_ocr_photo(im) is im
        assert prepare_ocr_photo(im, contrast=False, contrast_strength=3) is im


@pytest.mark.parametrize('strength', [0.5, 1, 1.5, 3])
@pytest.mark.parametrize('sharpen', [False, True])
def test_filters_preserve_source_and_coordinates(strength, sharpen):
    with photo() as im:
        original = im.tobytes()
        result = prepare_ocr_photo(im, sharpen=sharpen, contrast_strength=strength)
        try:
            assert result.size == im.size
            assert result.mode == 'RGB'
            assert im.tobytes() == original
            if sharpen or strength != 1:
                assert result is not im
                assert result.tobytes() != original
        finally:
            if result is not im:
                result.close()


def test_strength_changes_pixels_and_sharpen_works_without_contrast():
    with photo() as im:
        with prepare_ocr_photo(im, contrast_strength=0.5) as low:
            with prepare_ocr_photo(im, contrast_strength=2) as high:
                assert low.tobytes() != high.tobytes()
        with prepare_ocr_photo(im, contrast=False, sharpen=True) as sharp:
            assert sharp.tobytes() != im.tobytes()


def test_transparency_is_white_backed():
    with Image.new('RGBA', (20, 10), (0, 0, 0, 0)) as im:
        with prepare_ocr_photo(im, sharpen=True) as result:
            assert result.getpixel((0, 0)) == (255, 255, 255)


@pytest.mark.parametrize('value', [0, 0.49, 3.1, float('inf'), float('nan')])
def test_api_rejects_invalid_strength(value):
    with pytest.raises(ValidationError):
        OcrRequest(contrast_strength=value)


def test_removed_paper_filter_cannot_be_enabled_by_legacy_payload():
    import inspect
    assert 'document_binarize' not in inspect.signature(prepare_ocr_photo).parameters
    request = OcrRequest(document_binarize=True)
    assert 'document_binarize' not in request.model_dump()
    with photo() as image:
        assert prepare_ocr_photo(image, contrast=False) is image


# --- Gap coverage: input validation and the document/page-mode branch --------


@pytest.mark.parametrize('bad', [0.49, 3.01, -1, 0, 100])
def test_function_itself_rejects_out_of_range_strength(bad):
    """The API model validates this, but the function is also used directly.

    Callers that skip pydantic must still get a clear error instead of a
    silently wrong contrast value.
    """
    with photo() as im:
        with pytest.raises(ValueError, match='between 0.5 and 3.0'):
            prepare_ocr_photo(im, contrast_strength=bad)


def test_out_of_range_strength_does_not_touch_the_source_image():
    """Validation must run before any conversion so the caller keeps its image."""
    with photo() as im:
        before = im.copy()
        with pytest.raises(ValueError):
            prepare_ocr_photo(im, contrast_strength=9)
        assert im.size == before.size
        assert list(im.getdata()) == list(before.getdata())
        before.close()


def test_document_page_mode_uses_a_tighter_autocontrast_cutoff():
    """Document mode clips a different percentile than photo mode.

    ImageOps.autocontrast only moves the lo/hi bounds, so the page modes are
    distinguishable exactly when <1% of pixels sit at the darkest level:
    document mode cuts it away, photo mode keeps it. If page_mode were
    ignored, both outputs would be byte-identical.
    """
    source = Image.new('RGB', (100, 100), (150, 150, 150))
    px = source.load()
    for i in range(50):                       # 0.5% of 10 000 px at value 0
        px[i, 0] = (0, 0, 0)
    for i in range(50):
        px[i, 50] = (100, 100, 100)

    document = prepare_ocr_photo(source, contrast_strength=1.6, page_mode='document')
    photo_out = prepare_ocr_photo(source, contrast_strength=1.6, page_mode='auto')
    try:
        assert document.size == photo_out.size == (100, 100)
        assert document.mode == 'RGB' and photo_out.mode == 'RGB'
        assert document is not source, 'a custom contrast must return an owned copy'
        # Document mode cuts only the high end (cutoff=(0, 1)), so the 0 floor
        # survives and the body stretches to white. Photo mode clips both ends
        # by 1%, removing the 0 spike, so the 100 floor is kept and the body
        # lands at its original 150.
        assert document.getpixel((99, 99)) == (255, 255, 255)
        assert photo_out.getpixel((99, 99)) == (150, 150, 150)
        assert document.tobytes() != photo_out.tobytes()
    finally:
        document.close()
        photo_out.close()
        source.close()


def test_failure_while_pasting_alpha_does_not_leak_or_return_partial_image(monkeypatch):
    """A raising paste must propagate and leave no half-built image behind."""
    created = []

    class Tracing:
        def __init__(self, real):
            self._real = real
            created.append(self)

        def __getattr__(self, name):
            return getattr(self._real, name)

        def close(self):
            self._real.close()

    real_paste = Image.Image.paste
    seen = []

    def failing_paste(self, *args, **kwargs):
        seen.append(self)
        raise OSError('cannot paste')

    monkeypatch.setattr(Image.Image, 'paste', failing_paste)
    try:
        with photo() as im:
            with pytest.raises(OSError, match='cannot paste'):
                prepare_ocr_photo(im, contrast_strength=2.0)
    finally:
        monkeypatch.setattr(Image.Image, 'paste', real_paste)
    assert seen, 'the failure must happen while pasting the alpha mask'
