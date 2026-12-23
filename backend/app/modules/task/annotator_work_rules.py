"""How an annotator's own share of a run becomes numbers (spec 04-01 §任務資訊卡, §兩種入口並存).

Pure functions over the counts of ``AnnotatorShareRepository``; ``service/annotator_work.py`` is
their only user, so that the task card, the list and the dashboard show the same numbers.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import ROUND_HALF_UP, Decimal

__all__ = [
    "ShareCounts",
    "ShareKey",
    "StateCounts",
    "completion_rate",
    "resume_position",
    "taipei_day_start",
]

_TAIPEI = timezone(timedelta(hours=8))
"""Taipei time; it has no daylight saving."""

_TENTH = Decimal("0.1")
_ALL = Decimal("100.0")
_NOT_QUITE_ALL = Decimal("99.9")


@dataclass(frozen=True, slots=True)
class ShareKey:
    """One annotator's part of one run: what is assigned to the membership and not excluded.

    Attributes:
        membership_id: The annotator's membership in the task.
        run_id: The run.
    """

    membership_id: uuid.UUID
    run_id: uuid.UUID


@dataclass(frozen=True, slots=True)
class StateCounts:
    """The items of a share in one state.

    Attributes:
        items: How many there are.
        since_day_start: How many of them were submitted since the day began.
        last_position: The highest list position among them; ``None`` without any.
    """

    items: int = 0
    since_day_start: int = 0
    last_position: int | None = None


@dataclass(frozen=True, slots=True)
class ShareCounts:
    """A share by state; every item is in exactly one of them."""

    submitted: StateCounts = StateCounts()
    draft: StateCounts = StateCounts()
    pending: StateCounts = StateCounts()

    @property
    def total(self) -> int:
        """How many items the share has."""
        return self.submitted.items + self.draft.items + self.pending.items


def completion_rate(submitted: int, total: int) -> Decimal:
    """Return the submitted part in percent, rounded half up to one decimal place.

    It stays at 99.9 while anything is left, because 2,999 of 3,000 would round to 100.0.

    Raises:
        ValueError: The share has no item; there is no rate then, not 0.
    """
    if total < 1:
        raise ValueError("a share without items has no completion rate")
    if submitted >= total:
        return _ALL
    rate = (Decimal(submitted * 100) / Decimal(total)).quantize(_TENTH, ROUND_HALF_UP)
    return min(rate, _NOT_QUITE_ALL)


def taipei_day_start(now: datetime) -> datetime:
    """Return 00:00 in Taipei of the day ``now`` falls on there; ``now`` is aware."""
    return now.astimezone(_TAIPEI).replace(hour=0, minute=0, second=0, microsecond=0)


def resume_position(share: ShareCounts) -> int | None:
    """Return the list position an annotator goes on at.

    The last item not started; without one the last draft; without one the last item. ``None``
    when the share has no item.
    """
    for state in (share.pending, share.draft, share.submitted):
        if state.last_position is not None:
            return state.last_position
    return None
