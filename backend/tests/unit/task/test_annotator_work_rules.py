"""An annotator's numbers (spec annotator-work-stats; spec 04-01 Q39, Q41, Q43, Q44)."""

from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal

import pytest

from app.modules.task.annotator_work_rules import (
    ShareCounts,
    StateCounts,
    completion_rate,
    resume_position,
    taipei_day_start,
)

TAIPEI = timezone(timedelta(hours=8))
NEW_YORK = timezone(timedelta(hours=-5))


@pytest.mark.parametrize(
    ("submitted", "total", "rate"),
    [
        (0, 80, "0.0"),
        (1, 3, "33.3"),
        (2, 3, "66.7"),
        (32, 80, "40.0"),
        (1, 16, "6.3"),
        (1, 200_000, "0.0"),
        (2_999, 3_000, "99.9"),
        (199_999, 200_000, "99.9"),
        (3_000, 3_000, "100.0"),
    ],
)
def test_the_rate_has_one_decimal_and_is_full_only_when_all_is_done(
    submitted: int, total: int, rate: str
) -> None:
    """Scenario: 完成率的邊界."""
    assert completion_rate(submitted, total) == Decimal(rate)
    assert str(completion_rate(submitted, total)) == rate


def test_nothing_to_do_has_no_rate() -> None:
    with pytest.raises(ValueError, match="no completion rate"):
        completion_rate(0, 0)


@pytest.mark.parametrize(
    ("now", "start"),
    [
        (datetime(2026, 12, 22, 23, 59, 59, 999_000, TAIPEI), datetime(2026, 12, 21, 16)),
        (datetime(2026, 12, 23, tzinfo=TAIPEI), datetime(2026, 12, 22, 16)),
        (datetime(2026, 12, 23, 2, tzinfo=UTC), datetime(2026, 12, 22, 16)),
        (datetime(2026, 12, 22, 12, tzinfo=NEW_YORK), datetime(2026, 12, 22, 16)),
    ],
)  # fmt: skip
def test_the_day_begins_at_midnight_in_taipei(now: datetime, start: datetime) -> None:
    assert taipei_day_start(now) == start.replace(tzinfo=UTC)


def _state(last_position: int | None) -> StateCounts:
    return StateCounts(items=0 if last_position is None else 1, last_position=last_position)


@pytest.mark.parametrize(
    ("submitted", "draft", "pending", "position"),
    [
        (9, 8, 4, 4),
        (9, 3, None, 3),
        (9, None, None, 9),
        (None, 3, 7, 7),
        (None, None, None, None),
    ],
)
def test_going_on_prefers_what_was_not_started(
    submitted: int | None, draft: int | None, pending: int | None, position: int | None
) -> None:
    share = ShareCounts(_state(submitted), _state(draft), _state(pending))

    assert resume_position(share) == position
