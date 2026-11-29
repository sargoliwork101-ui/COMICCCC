from __future__ import annotations

import pytest

import comic_studio.browser as browser


def test_prompt_selects_browser_and_new_window():
    answers = iter(["3", "2"])
    printed = []
    selected = browser.ask_preferences(lambda _: next(answers), printed.append)
    assert selected == ("chrome", "new")
    assert any("Where should" in line for line in printed)
    assert any("Which browser" in line for line in printed)


def test_prompt_can_leave_browser_closed():
    selected = browser.ask_preferences(lambda _: "5", lambda _: None)
    assert selected == ("none", "existing")


def test_browser_preferences_round_trip(tmp_path, monkeypatch):
    monkeypatch.setenv("COMIC_STUDIO_DATA", str(tmp_path))
    browser.save_preferences("chrome", "new")
    assert browser.load_preferences() == ("chrome", "new")
    (tmp_path / "browser-preferences.json").write_text("not json", encoding="utf-8")
    assert browser.load_preferences() is None


def test_selected_browser_uses_new_window(monkeypatch):
    calls = []
    class Controller:
        def open(self, url, new):
            calls.append((url, new))
            return True
    monkeypatch.setattr(browser, "browser_command", lambda name: f"{name} %s")
    monkeypatch.setattr(browser.webbrowser, "get", lambda command: Controller())
    browser.open_url("http://127.0.0.1:8765", "edge", "new")
    assert calls == [("http://127.0.0.1:8765", 1)]


def test_existing_browser_uses_new_tab_and_default_is_not_forced(monkeypatch):
    calls = []
    monkeypatch.setattr(browser.webbrowser, "open", lambda url, new: calls.append((url, new)) or True)
    browser.open_url("http://127.0.0.1:8765", "default", "existing")
    assert calls == [("http://127.0.0.1:8765", 2)]


def test_unavailable_selected_browser_is_an_error_not_edge_fallback(monkeypatch):
    monkeypatch.setattr(browser, "browser_command", lambda name: (_ for _ in ()).throw(browser.BrowserError("not installed")))
    with pytest.raises(browser.BrowserError, match="not installed"):
        browser.open_url("http://127.0.0.1:8765", "firefox", "existing")


class _FakeSocket:
    """Stand-in for the listening socket so unit tests never bind a real port."""

    def close(self) -> None:
        pass


def test_interactive_launcher_asks_and_passes_both_choices(monkeypatch):
    import comic_studio.__main__ as launcher
    calls = []
    class Tty:
        def isatty(self): return True
    class Timer:
        def __init__(self, delay, callback): self.callback = callback; self.daemon = False
        def start(self): self.callback()
    monkeypatch.setattr(launcher, "_acquire_listening_socket", lambda host, port, **kwargs: _FakeSocket())
    monkeypatch.setattr(launcher.sys, "stdin", Tty())
    monkeypatch.setattr(launcher.sys, "argv", ["run.py"])
    monkeypatch.setattr(launcher, "load_preferences", lambda: None)
    monkeypatch.setattr(launcher, "ask_preferences", lambda: ("firefox", "new"))
    monkeypatch.setattr(launcher, "save_preferences", lambda name, window: calls.append(("saved", name, window)))
    monkeypatch.setattr(launcher.threading, "Timer", Timer)
    monkeypatch.setattr(launcher, "open_url", lambda url, name, window: calls.append((url, name, window)))
    monkeypatch.setattr(launcher, "run_server", lambda host, port, listening_socket=None: calls.append("server"))
    launcher.main()
    assert calls[0] == ("saved", "firefox", "new")
    assert calls[1] == ("http://127.0.0.1:8765", "firefox", "new")
    assert calls[-1] == "server"


def test_saved_launcher_choice_skips_prompt(monkeypatch):
    import comic_studio.__main__ as launcher
    calls = []
    class Tty:
        def isatty(self): return True
    class Timer:
        def __init__(self, delay, callback): self.callback = callback; self.daemon = False
        def start(self): self.callback()
    monkeypatch.setattr(launcher, "_acquire_listening_socket", lambda host, port, **kwargs: _FakeSocket())
    monkeypatch.setattr(launcher.sys, "stdin", Tty())
    monkeypatch.setattr(launcher.sys, "argv", ["run.py"])
    monkeypatch.setattr(launcher, "load_preferences", lambda: ("chrome", "new"))
    monkeypatch.setattr(launcher, "ask_preferences", lambda: (_ for _ in ()).throw(AssertionError("prompt called")))
    monkeypatch.setattr(launcher.threading, "Timer", Timer)
    monkeypatch.setattr(launcher, "open_url", lambda url, name, window: calls.append((url, name, window)))
    monkeypatch.setattr(launcher, "run_server", lambda host, port, listening_socket=None: None)
    launcher.main()
    assert calls == [("http://127.0.0.1:8765", "chrome", "new")]


def test_no_browser_launch_does_not_ask(monkeypatch):
    import comic_studio.__main__ as launcher
    monkeypatch.setattr(launcher, "_acquire_listening_socket", lambda host, port, **kwargs: _FakeSocket())
    monkeypatch.setattr(launcher.sys, "argv", ["run.py", "--no-browser"])
    monkeypatch.setattr(launcher, "ask_preferences", lambda: (_ for _ in ()).throw(AssertionError("prompt called")))
    monkeypatch.setattr(launcher, "run_server", lambda host, port, listening_socket=None: None)
    launcher.main()


# --- Gap coverage: preference file, command resolution, failure paths ------
#
# The launcher tests above only reach browser.py through ``main()`` with the
# browser/open_url functions stubbed out, so the real resolution logic was
# largely untested. The tests below exercise it directly.

import json
import os
import types

from comic_studio.browser import BrowserError, browser_command


def _os_with_name(name):
    """A stand-in for the module's ``os`` that changes only ``name``.

    Patching the real ``os.name`` would make pathlib refuse to build paths on
    this Linux host, so only the module's own reference is replaced.
    """
    return types.SimpleNamespace(**{**os.__dict__, "name": name})


@pytest.fixture
def pref_dir(tmp_path, monkeypatch):
    monkeypatch.setenv("COMIC_STUDIO_DATA", str(tmp_path))
    import comic_studio.paths as paths_mod

    paths_mod._CONFIG_CACHE = None
    yield tmp_path
    paths_mod._CONFIG_CACHE = None


def test_missing_preferences_file_is_not_an_error(pref_dir):
    assert browser.load_preferences() is None


@pytest.mark.parametrize("payload", ["{not json", "[]", '"a string"', "null", "123"])
def test_unreadable_or_non_dict_preferences_are_ignored(pref_dir, payload):
    """A corrupt settings file must fall back to asking, never crash the launcher."""
    (pref_dir / "browser-preferences.json").write_text(payload, encoding="utf-8")
    assert browser.load_preferences() is None


@pytest.mark.parametrize(
    "selected,window",
    [("safari", "existing"), ("chrome", "sideways"), (None, "new"), ("edge", None)],
)
def test_unknown_saved_values_are_rejected(pref_dir, selected, window):
    (pref_dir / "browser-preferences.json").write_text(
        json.dumps({"browser": selected, "window": window}), encoding="utf-8"
    )
    assert browser.load_preferences() is None


@pytest.mark.parametrize("selected,window", [("safari", "existing"), ("chrome", "sideways")])
def test_saving_an_invalid_choice_raises_and_writes_nothing(pref_dir, selected, window):
    with pytest.raises(ValueError, match="معتبر نیست"):
        browser.save_preferences(selected, window)
    assert browser.load_preferences() is None


def test_save_leaves_no_temporary_file_behind(pref_dir):
    browser.save_preferences("firefox", "existing")
    assert list(pref_dir.glob("*.tmp")) == []


def test_save_retries_a_locked_target_then_gives_up(pref_dir, monkeypatch):
    """Windows antivirus can hold the file; we retry, then surface the error."""
    import time as real_time

    attempts = []

    def always_locked(src, dst):
        attempts.append(dst)
        raise PermissionError("locked by another process")

    monkeypatch.setattr(browser.os, "replace", always_locked)
    monkeypatch.setattr(real_time, "sleep", lambda _s: None)
    with pytest.raises(PermissionError):
        browser.save_preferences("chrome", "existing")
    assert len(attempts) == 4, f"expected four attempts, got {len(attempts)}"


def test_save_succeeds_after_a_transient_lock(pref_dir, monkeypatch):
    import time as real_time

    calls = []
    real_replace = browser.os.replace

    def flaky(src, dst):
        calls.append(dst)
        if len(calls) < 3:
            raise PermissionError("still locked")
        return real_replace(src, dst)

    monkeypatch.setattr(browser.os, "replace", flaky)
    monkeypatch.setattr(real_time, "sleep", lambda _s: None)
    browser.save_preferences("edge", "new")
    assert len(calls) == 3
    assert browser.load_preferences() == ("edge", "new")


def test_default_browser_uses_an_empty_command():
    """An empty command means "whatever the OS prefers", decided by webbrowser."""
    assert browser_command("default") == ""


@pytest.mark.parametrize("name", ["edge", "chrome", "firefox"])
def test_missing_browser_raises_instead_of_substituting_another(monkeypatch, name):
    """Choosing Chrome must never silently open Firefox."""
    monkeypatch.setattr(browser.shutil, "which", lambda _name: None)
    monkeypatch.setattr(browser, "os", _os_with_name("posix"))
    with pytest.raises(BrowserError) as info:
        browser_command(name)
    assert browser.BROWSER_LABELS[name] in str(info.value)
    assert "not found" in str(info.value)


@pytest.mark.parametrize(
    "name,expected_alias,resolved",
    [
        ("chrome", "google-chrome", "/usr/bin/google-chrome"),
        ("edge", "microsoft-edge", "/usr/bin/microsoft-edge"),
        ("firefox", "firefox", "/usr/bin/firefox"),
    ],
)
def test_first_available_alias_wins(monkeypatch, name, expected_alias, resolved):
    seen = []

    def which(alias):
        seen.append(alias)
        return resolved if alias == expected_alias else None

    monkeypatch.setattr(browser.shutil, "which", which)
    monkeypatch.setattr(browser, "os", _os_with_name("posix"))
    assert browser_command(name) == f'"{resolved}" %s'
    assert expected_alias in seen


def test_later_alias_is_used_when_the_first_is_missing(monkeypatch):
    """chrome's later candidate (chromium) must still be tried."""
    monkeypatch.setattr(
        browser.shutil, "which",
        lambda alias: "/snap/bin/chromium" if alias == "chromium" else None,
    )
    monkeypatch.setattr(browser, "os", _os_with_name("posix"))
    assert browser_command("chrome") == '"/snap/bin/chromium" %s'


def test_windows_lookup_uses_the_installed_executable(monkeypatch, tmp_path):
    """On Windows the absolute .exe is used and PATH is never consulted.

    The candidate path contains Windows separators, so on this Linux host it can
    never exist as a real file; is_file() is what selects it, and that is the
    behaviour pinned here.
    """
    monkeypatch.setenv("ProgramFiles", str(tmp_path / "ProgramFiles"))
    monkeypatch.setattr(browser, "os", _os_with_name("nt"))
    monkeypatch.setattr(
        browser.Path, "is_file", lambda self: str(self).endswith("msedge.exe"),
    )
    monkeypatch.setattr(browser.shutil, "which", lambda _n: pytest.fail("PATH must not be consulted"))
    command = browser_command("edge")
    assert command.startswith('"') and command.endswith("%s") and "msedge.exe" in command


def test_windows_lookup_falls_back_to_path_when_no_executable_is_found(monkeypatch, tmp_path):
    monkeypatch.setenv("ProgramFiles", str(tmp_path / "ProgramFiles"))
    monkeypatch.setattr(browser, "os", _os_with_name("nt"))
    monkeypatch.setattr(browser.Path, "is_file", lambda self: False)
    monkeypatch.setattr(browser.shutil, "which", lambda n: "/usr/bin/msedge" if n == "msedge" else None)
    assert browser_command("edge") == '"/usr/bin/msedge" %s'


def test_windows_candidates_cover_all_three_roots(monkeypatch, tmp_path):
    for var in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData"):
        monkeypatch.setenv(var, str(tmp_path / var))
    candidates = browser._windows_candidates("firefox")
    assert len(candidates) == 3
    # The relative part is one Windows-style name, so on POSIX it stays a single
    # path segment containing backslashes; only the root prefix is checked.
    assert all(str(c).endswith("firefox.exe") for c in candidates), candidates


def test_windows_candidates_are_empty_for_an_unknown_browser():
    assert browser._windows_candidates("safari") == []


def test_browser_none_opens_nothing(monkeypatch):
    monkeypatch.setattr(browser.webbrowser, "open", lambda *a, **k: pytest.fail("must not open"))
    browser.open_url("http://127.0.0.1:8765/", "none")


def test_invalid_window_mode_is_rejected_before_opening(monkeypatch):
    monkeypatch.setattr(browser.webbrowser, "open", lambda *a, **k: pytest.fail("must not open"))
    with pytest.raises(BrowserError, match="Invalid browser window mode"):
        browser.open_url("http://127.0.0.1:8765/", "default", "popup")


def test_a_browser_that_reports_failure_is_an_error(monkeypatch):
    monkeypatch.setattr(browser.webbrowser, "open", lambda *a, **k: False)
    with pytest.raises(BrowserError, match="did not open"):
        browser.open_url("http://127.0.0.1:8765/", "default")


def test_browser_error_from_command_resolution_is_propagated(monkeypatch):
    monkeypatch.setattr(
        browser, "browser_command",
        lambda _b: (_ for _ in ()).throw(BrowserError("gone")),
    )
    with pytest.raises(BrowserError, match="gone"):
        browser.open_url("http://127.0.0.1:8765/", "chrome")


def test_unexpected_webbrowser_failure_is_wrapped(monkeypatch):
    """A platform error must become a readable BrowserError, not leak a traceback."""
    def boom(*a, **k):
        raise RuntimeError("no display")

    monkeypatch.setattr(browser.webbrowser, "open", boom)
    with pytest.raises(BrowserError, match="Could not open the browser: no display"):
        browser.open_url("http://127.0.0.1:8765/", "default")


def test_new_window_mode_asks_the_browser_for_a_window(monkeypatch):
    seen = {}
    monkeypatch.setattr(browser.webbrowser, "open", lambda url, new: seen.update(new=new) or True)
    browser.open_url("http://127.0.0.1:8765/", "default", "new")
    assert seen["new"] == 1


def test_explicit_browser_is_opened_through_its_command(monkeypatch):
    used = {}

    class FakeBrowser:
        def open(self, url, new):
            used.update(url=url, new=new)
            return True

    monkeypatch.setattr(browser, "browser_command", lambda b: f"cmd-{b}-%s")

    def fake_get(cmd):
        used["cmd"] = cmd
        return FakeBrowser()

    monkeypatch.setattr(browser.webbrowser, "get", fake_get)
    browser.open_url("http://127.0.0.1:8765/", "chrome", "new")
    assert used["cmd"] == "cmd-chrome-%s"
    assert used["url"] == "http://127.0.0.1:8765/" and used["new"] == 1


def test_prompt_repeats_invalid_answers_until_valid():
    queue = iter(["9", "abc", "3", "7", "1"])
    asked = []
    printed = []

    def input_fn(prompt):
        asked.append(prompt)
        return next(queue)

    assert browser.ask_preferences(input_fn, printed.append) == ("chrome", "existing")
    messages = "\n".join(printed)
    assert "Invalid choice. Enter a number from 1 to 5." in messages
    assert "Invalid choice. Enter 1 or 2." in messages
    assert len(asked) == 5


def test_enter_on_both_prompts_takes_the_defaults():
    answers = iter(["", ""])
    assert browser.ask_preferences(lambda _: next(answers), lambda _: None) == ("default", "existing")
