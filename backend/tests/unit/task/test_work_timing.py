"""How long an annotator says he worked, and when that is believed (annotation-submission).

Spec 04-02 §耗時 第 1–4、10、11 條. A time that cannot be right is unknown; it never keeps an
answer from being stored.
"""

from datetime import UTC, datetime, timedelta

import pytest

from app.modules.task.history_types import MAX_LEAD_TIME_MS, WorkTiming
from app.modules.task.work_timing import work_timing

NOW = datetime(2027, 1, 4, 9, 0, tzinfo=UTC)
STARTED = NOW - timedelta(minutes=5)
FIVE_MINUTES = 5 * 60 * 1000


@pytest.mark.parametrize("lead_time_ms", [0, 42_000, FIVE_MINUTES, FIVE_MINUTES + 60_000])
def test_a_time_that_fits_is_measured(lead_time_ms: int) -> None:
    """Scenario: 耗時的每一種. Two clocks may differ by up to a minute."""
    assert work_timing(STARTED, lead_time_ms, NOW) == WorkTiming.measured(STARTED, lead_time_ms)


@pytest.mark.parametrize(
    "lead_time_ms", [None, -1, FIVE_MINUTES + 60_001, FIVE_MINUTES + 61_000, 10**30]
)
def test_a_time_that_cannot_be_right_is_unknown(lead_time_ms: int | None) -> None:
    """Scenario: 耗時的每一種. When it began is kept."""
    assert work_timing(STARTED, lead_time_ms, NOW) == WorkTiming.unknown(STARTED)


def test_a_time_the_column_cannot_hold_is_unknown() -> None:
    long_ago = NOW - timedelta(days=365)

    assert work_timing(long_ago, MAX_LEAD_TIME_MS, NOW).lead_time_ms == MAX_LEAD_TIME_MS
    assert work_timing(long_ago, MAX_LEAD_TIME_MS + 1, NOW) == WorkTiming.unknown(long_ago)


@pytest.mark.parametrize(
    ("ahead", "lead_time_ms", "expected"),
    [
        (timedelta(seconds=30), 10_000, 10_000),
        (timedelta(seconds=30), 30_001, None),
        (timedelta(seconds=59), 0, 0),
        (timedelta(seconds=60), 0, None),
        (timedelta(seconds=61), 0, None),
        (timedelta(minutes=10), 42_000, None),
    ],
)
def test_work_never_begins_in_the_future(
    ahead: timedelta, lead_time_ms: int, expected: int | None
) -> None:
    assert work_timing(NOW + ahead, lead_time_ms, NOW) == WorkTiming(NOW, expected)
