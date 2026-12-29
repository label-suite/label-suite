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

from sqlalchemy import ColumnElement, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.repository.review_units import not_excluded

__all__ = ["ItemCounts", "UnsubmittedItem", "UnsubmittedItemRepository"]


@dataclass(frozen=True, slots=True)
class ItemCounts:
    """How many items a run has, and how many of them nobody has submitted yet."""

    items: int
    unsubmitted: int


@dataclass(frozen=True, slots=True)
class UnsubmittedItem:
    """An item nobody has submitted yet.

    Attributes:
        item_id: The item.
        position: Its place in the run's list, from 1.
        slot_id: Its first slot, by which its prepared text is found; it tells of nobody.
    """

    item_id: uuid.UUID
    position: int
    slot_id: uuid.UUID


def _still_counts() -> ColumnElement[bool]:
    """Return whether a slot was not excluded, for a statement about slots."""
    slot = TaskAnnotationAssignment
    excluded = select(func.count()).where(TaskAnnotationExclusion.assignment_id == slot.id)
    return excluded.correlate(slot).scalar_subquery() == 0


def _is_unsubmitted(run_id: uuid.UUID) -> ColumnElement[bool]:
    """Return whether nobody submitted a listed item, for a statement about ``TaskRunItem``.

    Its slots are found by the whole key and their units by theirs. The units have no index that
    begins with the run and the item, so they are not asked for by the item. The minimum is
    ``NULL`` for an item without a slot that counts, and such an item is none of these.
    """
    slot, unit, listed = TaskAnnotationAssignment, AnnotationReviewUnit, TaskRunItem
    units = select(func.count()).where(unit.assignment_id == slot.id).correlate(slot)
    is_open = case((units.scalar_subquery() == 0, 1), else_=0)
    return (
        select(func.min(is_open))
        .where(
            slot.task_run_id == run_id,
            slot.dataset_item_id == listed.dataset_item_id,
            _still_counts(),
        )
        .correlate(listed)
        .scalar_subquery()
        == 1
    )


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
        gone = (
            select(slot.dataset_item_id)
            .where(slot.task_run_id == run_id)
            .group_by(slot.dataset_item_id)
            .having(func.sum(case((_still_counts(), 1), else_=0)) == 0)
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

    async def page(self, run_id: uuid.UUID, limit: int, offset: int) -> list[UnsubmittedItem]:
        """Return one page of the items nobody has submitted yet, in list order.

        It goes through the list from its start, item by item, until the page is full.

        Args:
            run_id: The run.
            limit: The page size.
            offset: How many of them to skip; past the end the page is empty.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot, listed = TaskAnnotationAssignment, TaskRunItem
        page = (
            select(listed.dataset_item_id, listed.list_position)
            .where(listed.task_run_id == run_id, _is_unsubmitted(run_id))
            .order_by(listed.list_position)
            .limit(limit)
            .offset(offset)
        ).subquery("page")
        # Outside of the page, so that it is not looked up for the items that are skipped.
        first_slot = (
            select(slot.id)
            .where(
                slot.task_run_id == run_id,
                slot.dataset_item_id == page.c.dataset_item_id,
                slot.slot_no == 1,
            )
            .correlate(page)
            .scalar_subquery()
        )
        rows = await self._session.execute(
            select(page.c.dataset_item_id, page.c.list_position, first_slot).order_by(
                page.c.list_position
            )
        )
        return [UnsubmittedItem(*row) for row in rows]
