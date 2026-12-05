"""Unit tests for the shared UTC clock entry point and calendar-month arithmetic."""

from datetime import UTC, datetime, timedelta, timezone

import pytest

from app.core.clock import Clock, months_before, utc_now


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


@pytest.mark.parametrize(
    ("moment", "expected"),
    [
        (
            datetime(2027, 3, 31, 10, 0, tzinfo=UTC),
            datetime(2026, 2, 28, 10, 0, tzinfo=UTC),
        ),
        (
            datetime(2029, 3, 31, 8, 30, tzinfo=UTC),
            datetime(2028, 2, 29, 8, 30, tzinfo=UTC),
        ),
        (
            datetime(2027, 3, 15, 10, 0, 1, tzinfo=UTC),
            datetime(2026, 2, 15, 10, 0, 1, tzinfo=UTC),
        ),
    ],
    ids=["month_end_takes_february_28", "leap_year_takes_february_29", "mid_month_unchanged"],
)
def test_thirteen_months_before_keeps_the_moment_and_clamps_the_day(
    moment: datetime, expected: datetime
) -> None:
    assert months_before(moment, 13) == expected


def test_months_before_keeps_the_time_zone() -> None:
    taipei = timezone(timedelta(hours=8))
    moment = datetime(2027, 3, 31, 23, 59, 59, 999_999, tzinfo=taipei)

    result = months_before(moment, 13)

    assert result == datetime(2026, 2, 28, 23, 59, 59, 999_999, tzinfo=taipei)
    assert result.tzinfo is taipei


def test_zero_months_before_returns_the_same_moment() -> None:
    moment = datetime(2028, 2, 29, 12, tzinfo=UTC)

    assert months_before(moment, 0) == moment
