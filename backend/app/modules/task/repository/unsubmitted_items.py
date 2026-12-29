"""The items of a run nobody has submitted yet (repository layer; reviewer-list-summary D5, D6).

An item is one of them while none of the slots that still count has a review unit, which there is
exactly for a submitted slot. An item all of whose slots were excluded is not.

How many there are is a difference of three counts, each of which goes through the run once: right
after a publication nearly every item is one, and to ask each of them would take longest then. The
exclusions are only ever looked up by the key of a slot. Their table has those of every task and
nothing to tell a run by, so nothing starts from it or joins it.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRun,
)
from app.modules.task.repository.review_units import not_excluded

__all__ = ["ItemCounts", "UnsubmittedItemRepository"]


@dataclass(frozen=True, slots=True)
class ItemCounts:
    """How many items a run has, and how many of them nobody has submitted yet."""

    items: int
    unsubmitted: int


class UnsubmittedItemRepository:
    """Reads the items of a run without a submission; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def counts(self, run_id: uuid.UUID) -> ItemCounts:
        """Return how many items the run has, with one statement.

        Raises:
            sqlalchemy.exc.NoResultFound: There is no such run.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot, unit = TaskAnnotationAssignment, AnnotationReviewUnit
        begun = (
            select(unit.dataset_item_id).where(unit.run_id == run_id, not_excluded()).distinct()
        ).subquery("begun")
        exclusion = (
            select(func.count())
            .where(TaskAnnotationExclusion.assignment_id == slot.id)
            .correlate(slot)
            .scalar_subquery()
        )
        gone = (
            select(slot.dataset_item_id)
            .where(slot.task_run_id == run_id)
            .group_by(slot.dataset_item_id)
            .having(func.sum(case((exclusion == 0, 1), else_=0)) == 0)
        ).subquery("gone")
        row = (
            await self._session.execute(
                select(
                    TaskRun.item_count,
                    select(func.count()).select_from(begun).scalar_subquery(),
                    select(func.count()).select_from(gone).scalar_subquery(),
                ).where(TaskRun.id == run_id)
            )
        ).one()
        items, submitted, excluded = row
        return ItemCounts(items, items - (submitted or 0) - (excluded or 0))
