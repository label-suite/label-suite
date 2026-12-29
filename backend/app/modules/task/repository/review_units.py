"""Reads and writes of review units (repository layer; annotation-review-assignment D1, D5, D7).

The one place that says what state a unit is in and the one list of a run's units. ``unit_state``
is an SQL expression any statement about slots can select, filter or group by, and ``review_units``
the only order units are listed in; the totals count with the same expression. ``not_excluded`` is
the only condition for a unit that still counts. None of it holds a
decision, a reason or a correction, or says that there is a draft.

Who gets a unit is written by ``review_hand_out``. Nothing here commits: the caller owns the
transaction.
"""

import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from typing import Any, cast

from sqlalchemy import (
    ColumnElement,
    CursorResult,
    Join,
    Select,
    Subquery,
    case,
    func,
    join,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.work_states import ReviewUnitState

__all__ = [
    "AUTHOR",
    "LIST_POSITION",
    "SLOT_NO",
    "ReviewLoad",
    "ReviewUnitColumns",
    "ReviewUnitRepository",
    "ReviewUnitRow",
    "ReviewUnitState",
    "UnitStateCounts",
    "beside_exclusions",
    "has_no_exclusion",
    "in_state",
    "not_excluded",
    "review_units",
    "unit_state",
]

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
    """How many units of a run are in each state; excluded ones are in none."""

    pending: int
    disputed: int
    finalized: int

    @property
    def total(self) -> int:
        """How many units there are."""
        return self.pending + self.disputed + self.finalized


@dataclass(frozen=True, slots=True)
class ReviewLoad:
    """What one reviewer has in the task's current cycle: units pending and reviewed."""

    pending: int
    completed: int


def _list_position() -> ColumnElement[int]:
    """Return where the item of a unit stands in the list of its run.

    It is asked through the cycle, in which an item is in one run at most: the other key of the
    list, by run and position, would let the database go through the whole list for every unit.
    """
    unit = AnnotationReviewUnit
    cycle = select(TaskRun.task_run_cycle_id).where(TaskRun.id == unit.run_id).correlate(unit)
    return (
        select(TaskRunItem.list_position)
        .where(
            TaskRunItem.task_run_cycle_id == cycle.scalar_subquery(),
            TaskRunItem.dataset_item_id == unit.dataset_item_id,
        )
        .correlate(unit)
        .scalar_subquery()
    )


def _slot_no() -> ColumnElement[int]:
    """Return the number of a unit's slot within the item."""
    unit, slot = AnnotationReviewUnit, TaskAnnotationAssignment
    own = select(slot.slot_no).where(slot.id == unit.assignment_id)
    return own.correlate(unit).scalar_subquery()


def _author() -> ColumnElement[uuid.UUID]:
    """Return who submitted a unit, by membership; every unit was submitted by somebody."""
    unit = AnnotationReviewUnit
    return (
        select(AnnotationRecord.author_membership_id)
        .where(
            AnnotationRecord.run_id == unit.run_id,
            AnnotationRecord.assignment_id == unit.assignment_id,
            AnnotationRecord.status == constant("submitted"),
            # Says nothing more, but the index holds the records that are not abandoned, and
            # SQLite only uses it for a statement that says so.
            AnnotationRecord.status != constant("abandoned"),
        )
        .correlate(unit)
        .scalar_subquery()
    )


# Units are ordered by these two. They are looked up for each unit by a whole key, and never by a
# join: of a run PostgreSQL has no statistics of it takes every table for one row, and may then
# join each unit with all the others (7.1).
LIST_POSITION = _list_position().label("list_position")
SLOT_NO = _slot_no().label("slot_no")
AUTHOR = _author()


def _state(unit: type[AnnotationReviewUnit]) -> ColumnElement[ReviewUnitState]:
    """Return the state of a row of ``unit``; the only condition there is for it."""
    return case(
        (unit.review_version == 0, "pending"),
        (unit.settled_at.is_(None), "disputed"),
        else_="finalized",
    )


def in_state(state: ReviewUnitState) -> ColumnElement[bool]:
    """Return the condition that a unit is in one state, for a statement about units."""
    return _state(AnnotationReviewUnit) == state


def has_no_exclusion(slot_id: ColumnElement[uuid.UUID]) -> ColumnElement[bool]:
    """Return the condition that a slot was not excluded, looked up for each row it is asked for.

    It asks the index for the first exclusion at or after the slot and compares the two, which is
    one row whatever the table holds. Asked for equality or as ``NOT EXISTS``, PostgreSQL may read
    all exclusions again for every row, because it takes the rows for few or the table is small.
    Whoever counts a whole run goes by ``beside_exclusions`` instead.

    Args:
        slot_id: The slot's id in the enclosing query.
    """
    excluded = TaskAnnotationExclusion.assignment_id
    first = select(excluded).where(excluded >= slot_id).order_by(excluded).limit(1)
    found = first.correlate_except(TaskAnnotationExclusion).scalar_subquery()
    return found.is_distinct_from(slot_id)


def not_excluded() -> ColumnElement[bool]:
    """Return the condition that a unit was not excluded, for a statement about some units."""
    return has_no_exclusion(AnnotationReviewUnit.assignment_id.expression)


def beside_exclusions(rows: Subquery, slot_id: ColumnElement[uuid.UUID]) -> Join:
    """Return the slots or units of a run with their exclusions, for a statement that counts them.

    It is a full join on purpose. PostgreSQL does one by hash or by merging and never as a loop, so
    it goes through both sides once, whatever it takes their sizes for. That includes the
    exclusions of other tasks, which have nothing to tell a run by. They come with nothing on this
    side and do not count: whoever uses it counts ``slot_id``, and says nothing of it in a
    ``WHERE``, which would make another join of it.

    Args:
        rows: The slots or units.
        slot_id: The slot's id among their columns.
    """
    return join(
        rows, TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot_id, full=True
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
    unit = AnnotationReviewUnit
    return (
        select(
            unit.assignment_id,
            unit.dataset_item_id,
            LIST_POSITION,
            SLOT_NO,
            AUTHOR,
            unit.reviewer_membership_id,
            _state(unit),
            unit.review_version > 0,
        )
        .where(unit.task_id == task_id, AUTHOR.is_not(None))
        .order_by(LIST_POSITION, SLOT_NO)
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

    async def state_counts(
        self, run_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, UnitStateCounts]:
        """Return how many units of each run are in each state, with one statement.

        Every run asked for is in the result; excluded units are not counted.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        if not run_ids:
            return {}
        of_runs = select(unit).where(unit.run_id.in_(run_ids)).subquery("units")
        each = aliased(unit, of_runs)
        state = _state(each).label("state")
        left = case((TaskAnnotationExclusion.id.is_(None), each.assignment_id))
        rows = await self._session.execute(
            select(each.run_id, state, func.count(left))
            .select_from(beside_exclusions(of_runs, each.assignment_id.expression))
            .group_by(each.run_id, state)
        )
        found: dict[uuid.UUID, dict[str, int]] = {run_id: {} for run_id in run_ids}
        for run_id, name, count in rows:
            if run_id is not None:
                found[run_id][name] = count
        return {
            run_id: UnitStateCounts(
                pending=counts.get("pending", 0),
                disputed=counts.get("disputed", 0),
                finalized=counts.get("finalized", 0),
            )
            for run_id, counts in found.items()
        }

    async def loads(
        self, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, ReviewLoad]:
        """Return what each reviewer has in the cycle the task points at; nothing means zero.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        unit = AnnotationReviewUnit
        reviewed = case((unit.review_version > 0, 1), else_=0)
        runs = await self._current_runs(task_id)
        rows = await self._session.execute(
            select(unit.reviewer_membership_id, func.count(), func.sum(reviewed))
            .where(
                unit.run_id.in_(runs),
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
        runs = await self._current_runs(task_id)
        count = await self._session.scalar(
            select(func.count())
            .select_from(unit)
            .where(
                unit.run_id.in_(runs),
                unit.reviewer_membership_id.is_(None),
                unit.review_version == 0,
            )
        )
        return count or 0

    async def lock_slot(self, task_id: uuid.UUID, assignment_id: uuid.UUID) -> bool:
        """Lock the slot of a unit; return whether the task has it.

        It is ``FOR UPDATE``, as the annotator's own lock of it and that of the history: a weaker
        one would have to be raised later, with the unit held already. SQLite ignores it, so there
        the caller has to have written before. The task is compared through a function, which no
        index serves: with old statistics PostgreSQL would go through every slot of the task.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        found = await self._session.scalar(
            select(slot.id)
            .where(slot.id == assignment_id, func.coalesce(slot.task_id, slot.task_id) == task_id)
            .with_for_update()
        )
        return found is not None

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

    async def _current_runs(self, task_id: uuid.UUID) -> Sequence[uuid.UUID]:
        """Return the runs of the cycle the task points at.

        Not the open one: completing a task closes its cycle and keeps pointing at it, and its
        reviewers' work must still be there to see. They are read on their own, because within
        the statement about the units PostgreSQL may go through the units of every task.
        """
        found = await self._session.scalars(
            select(TaskRun.id)
            .join(Task, Task.current_run_cycle_id == TaskRun.task_run_cycle_id)
            .where(Task.id == task_id)
        )
        return found.all()
