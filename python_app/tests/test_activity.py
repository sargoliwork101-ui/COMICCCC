"""Tests for cooperative cancellation and the activity feed.

``activity.py`` sat at ~83%: the untested parts were exactly the ones that
matter when a user presses "stop" — the two-event sleep, the scope cleanup and
the rule that warnings/errors still get through after cancellation.
"""
from __future__ import annotations

import threading
import time

import pytest

from comic_studio import activity as act
from comic_studio.activity import (
    ActivityLog,
    JobCancelledError,
    cancellation_scope,
    check_cancelled,
    emit,
    is_job_cancelled,
    reporting,
    sleep_interruptible,
)


# --- activity log history -------------------------------------------------


def test_entries_get_increasing_ids_and_timestamps():
    log = ActivityLog()
    log.add("one")
    log.add("two", "success")
    entries = log.since()["entries"]
    assert [e["message"] for e in entries] == ["one", "two"]
    assert [e["id"] for e in entries] == [1, 2]
    assert all(e["time"] for e in entries)


def test_since_returns_only_entries_after_the_marker():
    log = ActivityLog()
    log.add("a")
    marker = log.since()["next"]
    log.add("b")
    result = log.since(marker)
    assert [e["message"] for e in result["entries"]] == ["b"]
    assert result["next"] == marker + 1


def test_empty_and_whitespace_messages_are_dropped():
    """A blank status line would render as an empty row in the UI."""
    log = ActivityLog()
    log.add("")
    log.add("   ")
    log.add(None)  # type: ignore[arg-type]
    assert log.since()["entries"] == []


def test_message_is_stripped():
    log = ActivityLog()
    log.add("  padded  ")
    assert log.since()["entries"][0]["message"] == "padded"


@pytest.mark.parametrize("kind", ["info", "success", "error", "warning"])
def test_known_kinds_are_kept(kind):
    log = ActivityLog()
    log.add("x", kind)
    assert log.since()["entries"][0]["kind"] == kind


@pytest.mark.parametrize("kind", ["debug", "", None, "ERROR"])
def test_unknown_kinds_fall_back_to_info(kind):
    """An invalid kind must not reach the UI, which styles by class name."""
    log = ActivityLog()
    log.add("x", kind)  # type: ignore[arg-type]
    assert log.since()["entries"][0]["kind"] == "info"


@pytest.mark.parametrize("raw,expected", [(0.5, 0.5), (-1, 0.0), (2, 1.0), (0, 0.0), (1, 1.0)])
def test_progress_is_clamped_to_the_unit_interval(raw, expected):
    log = ActivityLog()
    log.add("x", progress=raw)
    assert log.since()["entries"][0]["progress"] == expected


@pytest.mark.parametrize("bad", [float("nan"), float("inf"), float("-inf")])
def test_non_finite_progress_is_dropped_instead_of_stored(bad):
    """NaN/Inf would break the percentage bar; they must become "no progress"."""
    log = ActivityLog()
    log.add("x", progress=bad)
    assert log.since()["entries"][0]["progress"] is None


def test_missing_progress_stays_none():
    log = ActivityLog()
    log.add("x")
    assert log.since()["entries"][0]["progress"] is None


def test_limit_drops_the_oldest_entries():
    log = ActivityLog(limit=3)
    for i in range(5):
        log.add(f"m{i}")
    messages = [e["message"] for e in log.since()["entries"]]
    assert messages == ["m2", "m3", "m4"]
    assert [e["id"] for e in log.since()["entries"]] == [3, 4, 5]


def test_clear_returns_the_last_id_and_keeps_numbering_monotonic():
    """Ids must never be reused, so a polling client cannot re-read old entries."""
    log = ActivityLog()
    log.add("a")
    log.add("b")
    marker = log.clear()
    assert marker == 2
    assert log.since()["entries"] == []
    log.add("c")
    assert log.since()["entries"][0]["id"] == 3


def test_since_returns_copies_not_live_references():
    """A caller mutating the payload must not corrupt the log."""
    log = ActivityLog()
    log.add("a")
    payload = log.since()
    payload["entries"][0]["message"] = "tampered"
    assert log.since()["entries"][0]["message"] == "a"


def test_concurrent_adds_keep_unique_ids():
    log = ActivityLog(limit=500)

    def worker(n):
        for i in range(50):
            log.add(f"{n}-{i}")

    threads = [threading.Thread(target=worker, args=(n,)) for n in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    entries = log.since()["entries"]
    assert len(entries) == 400
    assert len({e["id"] for e in entries}) == 400


# --- cancellation signal --------------------------------------------------


def test_no_scope_means_not_cancelled():
    assert is_job_cancelled() is False
    check_cancelled()  # must not raise


def test_scope_exposes_the_event_and_restores_the_outer_state():
    outer = threading.Event()
    inner = threading.Event()
    with cancellation_scope(outer):
        assert is_job_cancelled() is False
        with cancellation_scope(inner):
            inner.set()
            assert is_job_cancelled() is True
        assert is_job_cancelled() is False, "the inner event must not leak out"
        outer.set()
        assert is_job_cancelled() is True
    assert is_job_cancelled() is False, "the scope must be fully restored"


def test_check_cancelled_raises_with_the_given_message():
    event = threading.Event()
    event.set()
    with cancellation_scope(event):
        with pytest.raises(JobCancelledError, match="custom stop"):
            check_cancelled("custom stop")
        with pytest.raises(JobCancelledError, match="لغو شد"):
            check_cancelled()


# --- interruptible sleep --------------------------------------------------


def test_sleep_returns_after_the_delay():
    started = time.monotonic()
    sleep_interruptible(0.05)
    assert time.monotonic() - started >= 0.04


def test_zero_or_negative_sleep_returns_immediately():
    for value in (0, -5):
        started = time.monotonic()
        sleep_interruptible(value)
        assert time.monotonic() - started < 0.2


def test_preset_event_raises_before_sleeping():
    event = threading.Event()
    event.set()
    started = time.monotonic()
    with pytest.raises(JobCancelledError, match="stopped"):
        sleep_interruptible(5, event, "stopped")
    assert time.monotonic() - started < 0.2, "a cancelled job must not wait the full delay"


def test_preset_scope_signal_raises():
    event = threading.Event()
    event.set()
    with cancellation_scope(event):
        with pytest.raises(JobCancelledError):
            sleep_interruptible(5)


def test_cancel_during_sleep_wakes_up_early():
    event = threading.Event()
    timer = threading.Timer(0.05, event.set)
    timer.start()
    started = time.monotonic()
    try:
        with pytest.raises(JobCancelledError):
            sleep_interruptible(5, event)
    finally:
        timer.cancel()
    assert time.monotonic() - started < 2, "cancellation must interrupt the wait"


def test_two_distinct_events_are_both_watched():
    """A caller event and the scope event are different objects: both must cancel."""
    scope_event = threading.Event()
    caller_event = threading.Event()
    with cancellation_scope(scope_event):
        timer = threading.Timer(0.05, scope_event.set)
        timer.start()
        started = time.monotonic()
        try:
            with pytest.raises(JobCancelledError):
                sleep_interruptible(5, caller_event)
        finally:
            timer.cancel()
        assert time.monotonic() - started < 2


def test_the_caller_event_alone_also_cancels_when_a_scope_exists():
    scope_event = threading.Event()
    caller_event = threading.Event()
    with cancellation_scope(scope_event):
        timer = threading.Timer(0.05, caller_event.set)
        timer.start()
        started = time.monotonic()
        try:
            with pytest.raises(JobCancelledError):
                sleep_interruptible(5, caller_event)
        finally:
            timer.cancel()
    assert time.monotonic() - started < 2


def test_same_event_in_both_places_does_not_double_wait():
    """When caller and scope share one event, the simple path is used."""
    event = threading.Event()
    with cancellation_scope(event):
        started = time.monotonic()
        sleep_interruptible(0.05, event)
    assert time.monotonic() - started < 2


# --- reporting ------------------------------------------------------------


def test_emit_without_a_reporter_is_silent():
    emit("nobody is listening")  # must not raise


def test_emit_forwards_to_the_active_reporter():
    seen = []
    with reporting(lambda message, kind, progress: seen.append((message, kind, progress))):
        emit("hello", "success", 0.5)
    assert seen == [("hello", "success", 0.5)]


def test_reporter_is_not_active_outside_its_scope():
    seen = []
    with reporting(lambda *a: seen.append(a)):
        pass
    emit("after")
    assert seen == []


def test_emit_raises_after_cancellation_for_progress_messages():
    """A cancelled job must stop queueing new work."""
    event = threading.Event()
    event.set()
    with cancellation_scope(event):
        with pytest.raises(JobCancelledError):
            emit("still working")


@pytest.mark.parametrize("kind", ["warning", "error"])
def test_warnings_and_errors_still_get_through_after_cancellation(kind):
    """The user must still see why a cancelled job failed."""
    seen = []
    event = threading.Event()
    event.set()
    reporter = lambda message, k, progress: seen.append((message, k))  # noqa: E731
    with cancellation_scope(event), reporting(reporter):
        emit("cleanup finished", kind)
    assert seen == [("cleanup finished", kind)]


def test_nested_reporting_restores_the_outer_reporter():
    outer, inner = [], []
    with reporting(lambda *a: outer.append(a)):
        with reporting(lambda *a: inner.append(a)):
            emit("in")
        emit("out")
    assert len(inner) == 1 and len(outer) == 1


def test_context_variables_default_to_none():
    """Both signals are per-context, so a fresh thread starts uncancelled."""
    assert act._reporter.get() is None
    assert act._cancel_signal.get() is None


def test_a_new_thread_starts_without_the_parent_cancel_state():
    """ContextVars are copied per thread; a worker must not inherit a set event."""
    event = threading.Event()
    event.set()
    observed = {}
    with cancellation_scope(event):
        assert is_job_cancelled() is True

        def worker():
            observed["cancelled"] = is_job_cancelled()

        thread = threading.Thread(target=worker)
        thread.start()
        thread.join()
    assert observed["cancelled"] is False, (
        "a fresh thread must not inherit the cancelled context"
    )
