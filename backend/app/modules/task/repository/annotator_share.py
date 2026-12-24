"""Reading one annotator's own part of a run (repository layer; B1, B5).

Every statement asks for the assignments of given memberships, so no count, item or progress of
anybody else leaves the database. No answer is selected and no whole record is read. What is
excluded or was taken back is not part of a share; the states come from ``slot_states``.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import ColumnElement, Select, and_, case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.annotator_work_rules import ShareCounts, ShareKey, StateCounts
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRunItem,
)
from app.modules.task.repository.slot_states import (
    SLOT_STATE,
    SlotState,
    join_slot_state,
    slot_state,
)

__all__ = ["AnnotatorShareRepository", "RunPosition", "ShareItemRow"]


@dataclass(frozen=True, slots=True)
class RunPosition:
    """A place in a run's list, from 1."""

    run_id: uuid.UUID
    position: int


@dataclass(frozen=True, slots=True)
class ShareItemRow:
    """One item of a share.

    Attributes:
        item_id: The dataset item.
        position: Its place in the run's list, from 1; the same for everybody.
        state: ``submitted``, ``draft`` or ``pending``.
        submitted_at: When it was submitted; ``None`` unless it was.
    """

    item_id: uuid.UUID
    position: int
    state: str
    submitted_at: datetime | None


def _of(shares: Collection[ShareKey]) -> tuple[ColumnElement[bool], ...]:
    """Return the conditions of the shares' slots.

    Both columns are compared on their own, so that either database can use its index of the
    run; a pair nobody asked for is dropped by the caller.
    """
    slot = TaskAnnotationAssignment
    return (
        slot.task_run_id.in_({share.run_id for share in shares}),
        slot.assignee_membership_id.in_({share.membership_id for share in shares}),
        TaskAnnotationExclusion.id.is_(None),
    )


def _listed() -> ColumnElement[bool]:
    return and_(
        TaskRunItem.task_run_id == TaskAnnotationAssignment.task_run_id,
        TaskRunItem.dataset_item_id == TaskAnnotationAssignment.dataset_item_id,
    )


def _places(share: ShareKey) -> Select[uuid.UUID, int]:
    """Select every slot of a share with its place in the run's list, in no order.

    The records are not joined: they are not needed for a place, and reading them all is slow.
    """
    slot = TaskAnnotationAssignment
    return (
        select(slot.id, TaskRunItem.list_position)
        .select_from(slot)
        .join(TaskRunItem, _listed())
        .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
        .where(*_of([share]))
    )


class AnnotatorShareRepository:
    """Reads annotators' shares; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def counts(
        self, shares: Collection[ShareKey], today_from: datetime
    ) -> Mapping[ShareKey, ShareCounts]:
        """Count the items of every share by state, in one ``SELECT``.

        Args:
            shares: The shares; at least one.
            today_from: From when on a submission counts as today's.

        Returns:
            The counts of the shares that have an item; the others are missing.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        today = case(
            (
                and_(
                    AnnotationRecord.status == "submitted",
                    AnnotationRecord.submitted_at >= today_from,
                ),
                1,
            )
        )
        rows = await self._session.execute(
            join_slot_state(
                select(
                    slot.assignee_membership_id,
                    slot.task_run_id,
                    slot_state(),
                    func.count(),
                    func.count(today),
                    func.max(TaskRunItem.list_position),
                )
                .select_from(slot)
                .join(TaskRunItem, _listed())
            )
            .where(*_of(shares))
            .group_by(slot.assignee_membership_id, slot.task_run_id, SLOT_STATE)
        )
        found: dict[ShareKey, dict[str, StateCounts]] = {}
        for membership_id, run_id, state, items, since, last in rows:
            if membership_id is not None:
                key = ShareKey(membership_id, run_id)
                found.setdefault(key, {})[state] = StateCounts(items, since, last)
        return {key: ShareCounts(**found[key]) for key in shares if key in found}

    async def page(
        self, share: ShareKey, state: SlotState | None, limit: int, offset: int
    ) -> list[ShareItemRow]:
        """Return one page of a share in list order.

        The position is unique in a run, so the order never depends on anything else.

        Args:
            share: The share.
            state: Only the items in this state, or ``None`` for all of them.
            limit: The page size.
            offset: How many matches to skip.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        if state is None:
            places = _places(share)
        else:
            places = (
                join_slot_state(
                    select(slot.id, TaskRunItem.list_position)
                    .select_from(slot)
                    .join(TaskRunItem, _listed())
                )
                .where(slot_state() == state)
                .where(*_of([share]))
            )
        page = (
            places.order_by(TaskRunItem.list_position).limit(limit).offset(offset).subquery("page")
        )
        rows = await self._session.execute(
            join_slot_state(
                select(
                    slot.dataset_item_id,
                    page.c.list_position,
                    slot_state(),
                    case((AnnotationRecord.status == "submitted", AnnotationRecord.submitted_at)),
                )
                .select_from(page)
                .join(slot, slot.id == page.c.id)
            ).order_by(page.c.list_position)
        )
        return [ShareItemRow(*row) for row in rows]

    async def position_of(self, share: ShareKey, item_id: uuid.UUID) -> int | None:
        """Return an item's place in the share alone, from 1; one ``SELECT``.

        Returns:
            ``None`` when the item is not in the share; why it is not is not told.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        places = _places(share)
        here = (
            places.with_only_columns(TaskRunItem.list_position)
            .where(slot.dataset_item_id == item_id)
            .correlate(None)
            .scalar_subquery()
        )
        before = await self._session.scalar(
            places.with_only_columns(func.count()).where(TaskRunItem.list_position <= here)
        )
        return before or None

    async def first_item(self, share: ShareKey) -> uuid.UUID:
        """Return the item that comes first in a share that has any; one ``SELECT``.

        Raises:
            sqlalchemy.exc.NoResultFound: The share is empty; a programming error.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self._session.execute(
            _places(share)
            .with_only_columns(TaskAnnotationAssignment.dataset_item_id)
            .order_by(TaskRunItem.list_position)
            .limit(1)
        )
        return found.scalar_one()

    async def slot_of(self, share: ShareKey, item_id: uuid.UUID) -> uuid.UUID | None:
        """Return the slot of an item that is in the share now, in one ``SELECT``.

        It reads the slots of that item alone, however large the share is.

        Returns:
            The slot, or ``None`` when the item is not in the share; why is not told.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        return await self._session.scalar(
            select(slot.id)
            .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
            .where(*_of([share]), slot.dataset_item_id == item_id)
            .order_by(slot.slot_no)
            .limit(1)
        )

    async def next_unsubmitted(self, share: ShareKey, after_item: uuid.UUID) -> uuid.UUID | None:
        """Return the next item of a share that is not submitted, in list order.

        It goes on after ``after_item`` and then from the start; each is one ``SELECT`` that
        stops at the first match. A saved draft is not submitted.

        Args:
            share: The share.
            after_item: The item to go on after; it is in the share.

        Returns:
            The item, or ``None`` when all others are submitted.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        here = await self._session.scalar(
            select(TaskRunItem.list_position).where(
                TaskRunItem.task_run_id == share.run_id, TaskRunItem.dataset_item_id == after_item
            )
        )
        left = (
            join_slot_state(
                select(slot.dataset_item_id).select_from(slot).join(TaskRunItem, _listed())
            )
            .where(*_of([share]), slot_state().in_(("draft", "pending")))
            .order_by(TaskRunItem.list_position)
            .limit(1)
        )
        following = await self._session.scalar(left.where(TaskRunItem.list_position > here))
        if following is not None:
            return following
        return await self._session.scalar(left.where(TaskRunItem.list_position < here))

    async def items_at(self, positions: Collection[RunPosition]) -> Mapping[RunPosition, uuid.UUID]:
        """Return the item at each place, in one ``SELECT``; a place without one is missing.

        Args:
            positions: The places; at least one. The caller found them in its own shares.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        rows = await self._session.execute(
            select(
                TaskRunItem.task_run_id, TaskRunItem.list_position, TaskRunItem.dataset_item_id
            ).where(
                TaskRunItem.task_run_id.in_({place.run_id for place in positions}),
                TaskRunItem.list_position.in_({place.position for place in positions}),
            )
        )
        found = {RunPosition(run_id, position): item_id for run_id, position, item_id in rows}
        return {place: found[place] for place in positions if place in found}
