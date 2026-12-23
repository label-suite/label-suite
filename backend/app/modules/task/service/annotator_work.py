"""An annotator's own numbers: the one place they come from (spec 04-01 §任務資訊卡 第 15 條).

The task card, the tasks to pick from, the list's total and, from #736 on, the annotator's rows
of the dashboard all read them here, so the same person never sees two different progresses of
one task. One question can name many tasks and still costs one statement. How fast somebody
works is unknown until #771 records it, and is filled in here for all of them at once.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.annotator_work_rules import (
    ShareCounts,
    ShareKey,
    completion_rate,
    resume_position,
    taipei_day_start,
)
from app.modules.task.repository import AnnotatorShareRepository, RunPosition
from app.modules.task.schemas import AnnotationItemStatus

__all__ = ["AnnotatorWork", "AnnotatorWorkReader", "ShareKey", "WorkStats"]


@dataclass(frozen=True, slots=True)
class WorkStats:
    """How far an annotator is with a share that has an item.

    Attributes:
        completion_rate: Submitted items in percent, to one decimal place.
        submitted_today: Items submitted since 00:00 today in Taipei.
        average_minutes_per_item: Minutes per item; ``None`` is unknown, never 0.
        all_submitted: Whether every item is submitted.
    """

    completion_rate: Decimal
    submitted_today: int
    average_minutes_per_item: float | None
    all_submitted: bool


@dataclass(frozen=True, slots=True)
class AnnotatorWork:
    """One share in numbers.

    Attributes:
        item_count: How many items it has.
        by_status: How many of them are in each status.
        stats: The progress; ``None`` without any item.
        resume_position: The list position to go on at; ``None`` without any item.
    """

    item_count: int
    by_status: Mapping[AnnotationItemStatus, int]
    stats: WorkStats | None
    resume_position: int | None


def _work(counts: ShareCounts) -> AnnotatorWork:
    done, total = counts.submitted.items, counts.total
    return AnnotatorWork(
        item_count=total,
        by_status={
            "submitted": done,
            "saved": counts.draft.items,
            "pending": counts.pending.items,
        },
        stats=None
        if total == 0
        else WorkStats(
            completion_rate=completion_rate(done, total),
            submitted_today=counts.submitted.since_day_start,
            average_minutes_per_item=None,
            all_submitted=done == total,
        ),
        resume_position=resume_position(counts),
    )


class AnnotatorWorkReader:
    """Reads annotators' own numbers in the caller's transaction; never commits.

    The caller has already established that every share belongs to the person who asks: nothing
    is checked here. A failed read is passed on and must never be shown as 0.

    Args:
        db: The caller's session, inside its ``read_snapshot`` when it reads more than this.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._shares = AnnotatorShareRepository(db)

    async def read(
        self, shares: Collection[ShareKey], *, now: datetime
    ) -> Mapping[ShareKey, AnnotatorWork]:
        """Return the numbers of every share, with one statement for all of them.

        Args:
            shares: The memberships and the runs to look at.
            now: The time of the request; it decides which day is today.

        Returns:
            One entry per share; one without any item has no progress.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed.
        """
        if not shares:
            return {}
        found = await self._shares.counts(shares, taipei_day_start(now))
        return {share: _work(found.get(share, ShareCounts())) for share in shares}

    async def resume_items(
        self, work: Mapping[ShareKey, AnnotatorWork]
    ) -> Mapping[ShareKey, uuid.UUID]:
        """Return the dataset item to go on with in each share that has one.

        Args:
            work: What ``read`` returned, from the same transaction.

        Raises:
            KeyError: A position is no longer in its run; the two reads saw different states.
            sqlalchemy.exc.SQLAlchemyError: The read failed.
        """
        places = {
            share: RunPosition(share.run_id, each.resume_position)
            for share, each in work.items()
            if each.resume_position is not None
        }
        if not places:
            return {}
        items = await self._shares.items_at(set(places.values()))
        return {share: items[place] for share, place in places.items()}
