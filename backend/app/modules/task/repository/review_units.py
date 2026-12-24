"""Reads and writes of review units (repository layer; annotation-review-assignment D1, D5, D7).

The one place that says what state a unit is in and the one list of a run's units. ``unit_state``
is an SQL expression any statement about slots can select, filter or group by, and ``review_units``
the only order units are listed in; the totals count with the same expression. None of it holds a
decision, a reason or a correction, or says that there is a draft.

Who gets a unit is written by ``review_hand_out``. Nothing here commits: the caller owns the
transaction.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from typing import Any, Literal, cast

from sqlalchemy import ColumnElement, CursorResult, Select, case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskRun,
    TaskRunItem,
)

__all__ = [
    "ReviewLoad",
    "ReviewUnitColumns",
    "ReviewUnitRepository",
    "ReviewUnitRow",
    "ReviewUnitState",
    "UnitStateCounts",
    "in_list_order",
    "review_units",
    "unit_state",
]

type ReviewUnitState = Literal["pending", "disputed", "finalized"]
"""How far a review unit is: nobody reviewed it, somebody did, or it is settled."""

ReviewUnitColumns = tuple[
    uuid.UUID, uuid.UUID, int, int, uuid.UUID, uuid.UUID | None, ReviewUnitState, bool
]
"""The columns of ``review_units``, in the order of ``ReviewUnitRow``'s fields."""


@dataclass(frozen=True, slots=True)
class ReviewUnitRow:
    """One review unit as a list shows it.

    Attributes:
        assignment_id: The slot, which is the unit's identity.
        dataset_item_id: The item it is about.
        list_position: Where the item stands in the run's list, from 1.
        slot_no: The slot's number within the item, from 1.
        annotator_membership_id: Who submitted the annotation, whoever holds the slot now.
        reviewer_membership_id: Whose review it is; ``None`` when nobody took it.
        state: How far it is.
        reviewed: Whether a review was sent.
    """

    assignment_id: uuid.UUID
    dataset_item_id: uuid.UUID
    list_position: int
    slot_no: int
    annotator_membership_id: uuid.UUID
    reviewer_membership_id: uuid.UUID | None
    state: ReviewUnitState
    reviewed: bool


@dataclass(frozen=True, slots=True)
class UnitStateCounts:
    """How many units of a run are in each state."""

    pending: int
    disputed: int
    finalized: int


@dataclass(frozen=True, slots=True)
class ReviewLoad:
    """What one reviewer has in the task's current cycle: units pending and reviewed."""

    pending: int
    completed: int


def _state(unit: type[AnnotationReviewUnit]) -> ColumnElement[ReviewUnitState]:
    """Return the state of a row of ``unit``; the only condition there is for it."""
    return case(
        (unit.review_version == 0, "pending"),
        (unit.settled_at.is_(None), "disputed"),
        else_="finalized",
    )


def unit_state(assignment_id: ColumnElement[uuid.UUID]) -> ColumnElement[ReviewUnitState]:
    """Return the state of the unit of a slot, for a statement about slots.

    It can be selected, filtered and grouped by. Without a unit, which is before the first
    submission, it is SQL ``NULL``.

    Args:
        assignment_id: The slot's id in the enclosing statement.
    """
    unit = aliased(AnnotationReviewUnit)
    return select(_state(unit)).where(unit.assignment_id == assignment_id).scalar_subquery()


def _units(task_id: uuid.UUID) -> Select[*ReviewUnitColumns]:
    unit, slot = AnnotationReviewUnit, TaskAnnotationAssignment
    return (
        in_list_order(
            select(
                unit.assignment_id,
                slot.dataset_item_id,
                TaskRunItem.list_position,
                slot.slot_no,
                AnnotationRecord.author_membership_id,
                unit.reviewer_membership_id,
                _state(unit),
                unit.review_version > 0,
            )
        )
        .join(
            AnnotationRecord,
            (AnnotationRecord.run_id == unit.run_id)
            & (AnnotationRecord.assignment_id == unit.assignment_id)
            & (AnnotationRecord.status == "submitted"),
        )
        .where(unit.task_id == task_id)
    )


def review_units(task_id: uuid.UUID, run_id: uuid.UUID) -> Select[*ReviewUnitColumns]:
    """Return the statement that lists a run's units in list order, by slot within an item.

    Whoever lists units adds conditions and pages to it, and never orders them anew.
    """
    return _units(task_id).where(AnnotationReviewUnit.run_id == run_id)


class ReviewUnitRepository:
    """Reads and writes ``annotation_review_unit``; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find(self, task_id: uuid.UUID, assignment_id: uuid.UUID) -> ReviewUnitRow | None:
        """Return one unit of the task, ``None`` before its slot was submitted.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        query = _units(task_id).where(AnnotationReviewUnit.assignment_id == assignment_id)
        row = (await self._session.execute(query)).tuples().one_or_none()
        return None if row is None else ReviewUnitRow(*row)

    async def progress(self, assignment_id: uuid.UUID) -> tuple[bool, bool]:
        """Return whether a review of the slot was sent, and whether its unit is finalized.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        query = select(unit.review_version > 0, unit.settled_at.is_not(None))
        row = (
            await self._session.execute(query.where(unit.assignment_id == assignment_id))
        ).one_or_none()
        return (False, False) if row is None else (bool(row[0]), bool(row[1]))

    async def reviewed_by(
        self, assignment_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, uuid.UUID]:
        """Return the account that sent a review of each unit; the others are left out.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        rows = await self._session.execute(
            select(unit.assignment_id, TaskMembership.user_id)
            .join(TaskMembership, TaskMembership.id == unit.reviewer_membership_id)
            .where(unit.assignment_id.in_(assignment_ids), unit.review_version > 0)
        )
        return {assignment_id: user_id for assignment_id, user_id in rows.tuples()}

    async def reviewed_or_held(
        self, membership_id: uuid.UUID, user_id: uuid.UUID, assignment_ids: Collection[uuid.UUID]
    ) -> set[uuid.UUID]:
        """Return which units are the membership's or were reviewed by the account.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        by_account = (unit.review_version > 0) & (TaskMembership.user_id == user_id)
        found = await self._session.scalars(
            select(unit.assignment_id)
            .join(TaskMembership, TaskMembership.id == unit.reviewer_membership_id)
            .where(
                unit.assignment_id.in_(assignment_ids),
                (unit.reviewer_membership_id == membership_id) | by_account,
            )
        )
        return set(found)

    async def state_counts(self, run_id: uuid.UUID) -> UnitStateCounts:
        """Return how many units of the run are in each state, with one statement.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        state = _state(unit).label("state")
        rows = await self._session.execute(
            select(state, func.count()).where(unit.run_id == run_id).group_by(state)
        )
        found: dict[str, int] = {name: count for name, count in rows.tuples()}
        return UnitStateCounts(
            pending=found.get("pending", 0),
            disputed=found.get("disputed", 0),
            finalized=found.get("finalized", 0),
        )

    async def loads(
        self, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, ReviewLoad]:
        """Return what each reviewer has in the cycle the task points at; nothing means zero.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        reviewed = case((unit.review_version > 0, 1), else_=0)
        rows = await self._session.execute(
            select(unit.reviewer_membership_id, func.count(), func.sum(reviewed))
            .where(
                unit.run_id.in_(_current_runs(task_id)),
                unit.reviewer_membership_id.in_(membership_ids),
            )
            .group_by(unit.reviewer_membership_id)
        )
        return {
            reviewer: ReviewLoad(pending=total - int(done), completed=int(done))
            for reviewer, total, done in rows.tuples()
            if reviewer is not None
        }

    async def unassigned_count(self, task_id: uuid.UUID) -> int:
        """Return how many units of the cycle the task points at nobody has.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        count = await self._session.scalar(
            select(func.count())
            .select_from(unit)
            .where(
                unit.run_id.in_(_current_runs(task_id)),
                unit.reviewer_membership_id.is_(None),
                unit.review_version == 0,
            )
        )
        return count or 0

    async def lock(self, task_id: uuid.UUID, assignment_id: uuid.UUID) -> bool:
        """Lock one unit of the task by writing back what is there; return whether it exists.

        It is a write because SQLite ignores ``FOR UPDATE``, and two windows would both read the
        same version of what they are about to change.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        found = await self._session.execute(
            update(unit)
            .where(unit.assignment_id == assignment_id, unit.task_id == task_id)
            .values(review_version=unit.review_version)
            .execution_options(synchronize_session=False)
        )
        return cast("CursorResult[Any]", found).rowcount == 1


def in_list_order[*Row](statement: Select[*Row]) -> Select[*Row]:
    """Join the slot and the run's list to a statement about units, in the order of the list."""
    unit, slot = AnnotationReviewUnit, TaskAnnotationAssignment
    return (
        statement.join_from(unit, slot, slot.id == unit.assignment_id)
        .join(
            TaskRunItem,
            (TaskRunItem.task_run_id == slot.task_run_id)
            & (TaskRunItem.dataset_item_id == slot.dataset_item_id),
        )
        .order_by(TaskRunItem.list_position, slot.slot_no)
    )


def _current_runs(task_id: uuid.UUID) -> Select[uuid.UUID]:
    """The runs of the cycle the task points at.

    Not the open one: completing a task closes its cycle and keeps pointing at it, and its
    reviewers' work must still be there to see.
    """
    return (
        select(TaskRun.id)
        .join(Task, Task.current_run_cycle_id == TaskRun.task_run_cycle_id)
        .where(Task.id == task_id)
    )
