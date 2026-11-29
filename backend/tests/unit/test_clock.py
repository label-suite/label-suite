"""Unit tests for the shared UTC clock entry point."""

from datetime import UTC, datetime, timedelta

from app.core.clock import Clock, utc_now


def test_utc_now_returns_timezone_aware_utc_time() -> None:
    value = utc_now()

    assert value.tzinfo is not None
    assert value.utcoffset() == timedelta(0)


def test_utc_now_is_close_to_system_time() -> None:
    before = datetime.now(UTC)
    value = utc_now()
    after = datetime.now(UTC)

    assert before <= value <= after


def test_utc_now_satisfies_the_clock_alias() -> None:
    clock: Clock = utc_now

    assert isinstance(clock(), datetime)
