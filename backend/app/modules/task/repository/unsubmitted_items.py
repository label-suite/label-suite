"""The items of a run nobody has submitted yet (repository layer; reviewer-list-summary D5, D6).

An item is one of them while none of the slots that still count has a review unit, which there is
exactly for a submitted slot. An item all of whose slots were excluded is not.

How many there are is a difference: the items with a slot that counts, less those with a unit that
does. Each number goes through the run once and through the exclusions of every task once: right
after a publication nearly every item is one, and to ask each of them would take longest then. The
page does ask item by item, and looks up one row for each slot.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import ColumnElement, ScalarSelect, Select, and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.repository.review_units import beside_exclusions, has_no_exclusion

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


def _items_of(rows: Select[uuid.UUID, uuid.UUID]) -> ScalarSelect[int]:
    """Return how many items some slots or units are of that were not excluded.

    Args:
        rows: The slot's id and the item of each.
    """
    each = rows.subquery("each")
    slot_id, item_id = each.c
    counts = case((TaskAnnotationExclusion.id.is_(None), slot_id))
    items = (
        select(item_id)
        .select_from(beside_exclusions(each, slot_id))
        .group_by(item_id)
        .having(func.count(counts) > 0)
    )
    return select(func.count()).select_from(items.subquery("items")).scalar_subquery()


def _first_slot(run_id: uuid.UUID, *conditions: ColumnElement[bool]) -> ScalarSelect[int]:
    """Return a slot of a listed item that counts and meets the conditions, ``NULL`` without one.

    For a statement about ``TaskRunItem``. The slots are found by the whole key and it stops at the
    first, so an item that was submitted costs one of its slots and not all of them.
    """
    slot, listed = TaskAnnotationAssignment, TaskRunItem
    return (
        select(slot.slot_no)
        .where(
            slot.task_run_id == run_id,
            slot.dataset_item_id == listed.dataset_item_id,
            *conditions,
            has_no_exclusion(slot.id.expression),
        )
        .limit(1)
        .correlate(listed)
        .scalar_subquery()
    )


def _is_unsubmitted(run_id: uuid.UUID) -> ColumnElement[bool]:
    """Return whether nobody submitted a listed item, for a statement about ``TaskRunItem``.

    The units have no index that begins with the run and the item, so they are asked for by slot.
    """
    slot, unit = TaskAnnotationAssignment, AnnotationReviewUnit
    units = select(func.count()).where(unit.assignment_id == slot.id).correlate(slot)
    submitted = _first_slot(run_id, units.scalar_subquery() > 0)
    return and_(submitted.is_(None), _first_slot(run_id).is_not(None))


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
        slots = select(slot.id, slot.dataset_item_id).where(slot.task_run_id == run_id)
        units = select(unit.assignment_id, unit.dataset_item_id).where(unit.run_id == run_id)
        items, left, submitted = (
            await self._session.execute(
                select(TaskRun.item_count, _items_of(slots), _items_of(units)).where(
                    TaskRun.id == run_id
                )
            )
        ).one()
        return ItemCounts(items, left - submitted)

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
