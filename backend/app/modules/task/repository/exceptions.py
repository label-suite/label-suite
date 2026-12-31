"""What is left to the project leader (repository layer; final-exceptions E1).

An exception is a vote for neither side that nobody has resolved, in a slot that was not excluded.
``open_exceptions`` is the only list of them, and the page, a place and the next one all go by it.
What a statement asks for each vote it looks up by a whole key, and never joins: of a run PostgreSQL
has no statistics of it takes every table for one row (7.1). No answer, choice or reason comes out
of this file, and nothing is written.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass

from sqlalchemy import (
    ColumnElement,
    ScalarSelect,
    Select,
    Subquery,
    and_,
    case,
    func,
    or_,
    select,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    AnnotationReviewUnit,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.models.rulings import AnnotationArbitrationVote
from app.modules.task.repository.resolutions import is_unresolved
from app.modules.task.repository.review_units import has_no_exclusion
from app.modules.task.repository.review_viewers import own_open_slots

__all__ = [
    "ExceptionColumns",
    "ExceptionRepository",
    "ExceptionRow",
    "LocatedException",
    "NextException",
    "UnitPeople",
    "left_to_the_leader",
    "open_exceptions",
]

ExceptionColumns = tuple[uuid.UUID, uuid.UUID, uuid.UUID, int, int, int, str, uuid.UUID]
"""The columns of ``open_exceptions``, in the order of ``ExceptionRow``'s first fields."""


@dataclass(frozen=True, slots=True)
class ExceptionRow:
    """An item that is left to resolve, as a list shows it.

    Attributes:
        id: The vote for neither side, which is the item's identity.
        assignment_id: The review unit.
        dataset_item_id: The item of the dataset.
        list_position: Where that stands in the run's list, from 1.
        slot_no: The slot's number within it, from 1.
        item_no: Which item of the unit it is, from 1.
        output_key: The output type.
        annotator_membership_id: Who submitted the annotation.
        of_item: How many exceptions the item of the dataset has.
    """

    id: uuid.UUID
    assignment_id: uuid.UUID
    dataset_item_id: uuid.UUID
    list_position: int
    slot_no: int
    item_no: int
    output_key: str
    annotator_membership_id: uuid.UUID
    of_item: int


@dataclass(frozen=True, slots=True)
class LocatedException:
    """An item that was left to the project leader, resolved or not.

    Attributes:
        id: The vote.
        assignment_id: The review unit.
        dataset_item_id: The item of the dataset.
        list_position: Where that stands in the run's list, from 1.
        item_no: Which item of the unit it is, from 1.
        is_open: Whether nobody has resolved it.
    """

    id: uuid.UUID
    assignment_id: uuid.UUID
    dataset_item_id: uuid.UUID
    list_position: int
    item_no: int
    is_open: bool


@dataclass(frozen=True, slots=True)
class UnitPeople:
    """Who had a part in a unit that was ruled on, each by membership.

    Attributes:
        annotator: Who submitted it.
        reviewer: Who sent its last review.
        ruler: Who ruled on it.
        users: The account of each membership.
    """

    annotator: uuid.UUID
    reviewer: uuid.UUID
    ruler: uuid.UUID
    users: Mapping[uuid.UUID, uuid.UUID]


@dataclass(frozen=True, slots=True)
class NextException:
    """Where somebody can go on.

    Attributes:
        id: The first exception he can open; ``None`` without one.
        has_blocked: Whether there are others, all of which wait for his own annotation.
    """

    id: uuid.UUID | None
    has_blocked: bool


def _of_slot[T](column: InstrumentedAttribute[T]) -> ScalarSelect[T]:
    """Return a column of the slot of a vote."""
    vote, slot = AnnotationArbitrationVote, TaskAnnotationAssignment
    return select(column).where(slot.id == vote.assignment_id).correlate(vote).scalar_subquery()


def _list_position() -> ScalarSelect[int]:
    """Return where the item of a vote stands in its run's list; see ``review_units``."""
    vote, listed = AnnotationArbitrationVote, TaskRunItem
    cycle = select(TaskRun.task_run_cycle_id).where(TaskRun.id == vote.run_id).correlate(vote)
    item = _of_slot(TaskAnnotationAssignment.dataset_item_id)
    return (
        select(listed.list_position)
        .where(listed.task_run_cycle_id == cycle.scalar_subquery(), listed.dataset_item_id == item)
        .correlate(vote)
        .scalar_subquery()
    )


def _author() -> ScalarSelect[uuid.UUID]:
    """Return who submitted the unit of a vote, by membership; see ``review_units.AUTHOR``."""
    vote = AnnotationArbitrationVote
    return (
        select(AnnotationRecord.author_membership_id)
        .where(
            AnnotationRecord.run_id == vote.run_id,
            AnnotationRecord.assignment_id == vote.assignment_id,
            AnnotationRecord.status == constant("submitted"),
            # As in ``review_units``: SQLite needs it to use the index.
            AnnotationRecord.status != constant("abandoned"),
        )
        .correlate(vote)
        .scalar_subquery()
    )


def open_exceptions(run_id: uuid.UUID) -> Select[*ExceptionColumns]:
    """Return the statement that lists what is left to resolve in a run, in the list's order.

    That is by item of the dataset, by slot and then as the items were ruled on. Whoever lists
    exceptions adds pages to it and never orders them anew.
    """
    vote = AnnotationArbitrationVote
    place = _list_position().label("list_position")
    slot_no = _of_slot(TaskAnnotationAssignment.slot_no).label("slot_no")
    return (
        select(
            vote.id,
            vote.assignment_id,
            _of_slot(TaskAnnotationAssignment.dataset_item_id).label("dataset_item_id"),
            place,
            slot_no,
            vote.item_no,
            vote.output_key,
            _author().label("annotator_membership_id"),
        )
        .where(
            vote.run_id == run_id,
            vote.choice == constant("neither"),
            is_unresolved(vote.run_id.expression, vote.id.expression),
            has_no_exclusion(vote.assignment_id.expression),
        )
        .order_by(place, slot_no, vote.item_no)
    )


def _order(rows: Subquery) -> tuple[ColumnElement[int], ColumnElement[int], ColumnElement[int]]:
    return rows.c.list_position, rows.c.slot_no, rows.c.item_no


async def left_to_the_leader(
    db: AsyncSession, task_id: uuid.UUID, assignment_ids: Collection[uuid.UUID]
) -> frozenset[uuid.UUID]:
    """Return which of these units of a task have something left to resolve, in one statement.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The statement failed.
    """
    vote = AnnotationArbitrationVote
    if not assignment_ids:
        return frozenset()
    found = await db.scalars(
        select(vote.assignment_id)
        .where(
            vote.assignment_id.in_(assignment_ids),
            # Through a function, which no index serves: the votes are found by their units.
            func.coalesce(vote.task_id, vote.task_id) == task_id,
            vote.choice == constant("neither"),
            is_unresolved(vote.run_id.expression, vote.id.expression),
            has_no_exclusion(vote.assignment_id.expression),
        )
        .distinct()
    )
    return frozenset(found)


class ExceptionRepository:
    """Reads what is left to resolve.

    Every method passes a failed statement on unchanged, as ``sqlalchemy.exc.SQLAlchemyError``.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def page(self, run_id: uuid.UUID, limit: int, offset: int) -> list[ExceptionRow]:
        """Return one page of the exceptions of a run; past the end it is empty."""
        rows = open_exceptions(run_id).order_by(None).subquery("open")
        of_item = func.count().over(partition_by=rows.c.dataset_item_id)
        query = select(rows, of_item).order_by(*_order(rows)).limit(limit).offset(offset)
        return [ExceptionRow(*row) for row in await self._session.execute(query)]

    async def position_of(self, run_id: uuid.UUID, exception_id: uuid.UUID) -> int:
        """Return the place of an open exception in the list, from 1.

        Raises:
            sqlalchemy.exc.NoResultFound: It is not open; a fault of the caller.
        """
        this = open_exceptions(run_id).where(AnnotationArbitrationVote.id == exception_id)
        found = (await self._session.execute(this)).one()
        rows = open_exceptions(run_id).order_by(None).subquery("open")
        place, slot_no, item_no = _order(rows)
        before = or_(
            place < found.list_position,
            and_(place == found.list_position, slot_no < found.slot_no),
            and_(
                place == found.list_position,
                slot_no == found.slot_no,
                item_no <= found.item_no,
            ),
        )
        counted = await self._session.scalar(select(func.count()).select_from(rows).where(before))
        return counted or 0

    async def next_open(
        self, run_id: uuid.UUID, user_id: uuid.UUID, unit_id: uuid.UUID | None = None
    ) -> NextException:
        """Return the first exception an account can open: of one unit first, then of the list.

        He cannot open one of an item of the dataset he still has to annotate himself.

        Args:
            run_id: The run.
            user_id: The account.
            unit_id: The unit to go on with, or ``None`` to begin with the list.
        """
        rows = open_exceptions(run_id).order_by(None).subquery("open")
        owed = (
            own_open_slots(run_id, user_id)
            .where(TaskAnnotationAssignment.dataset_item_id == rows.c.dataset_item_id)
            # Counted, because of ``NOT EXISTS`` PostgreSQL makes a join (``reviewer_share``).
            .with_only_columns(func.count())
            .correlate(rows)
            .scalar_subquery()
        )
        is_blocked = case((owed > 0, 1), else_=0).label("is_blocked")
        elsewhere = case((rows.c.assignment_id == unit_id, 0), else_=1)
        query = select(rows.c.id, is_blocked).order_by(is_blocked, elsewhere, *_order(rows))
        row = (await self._session.execute(query.limit(1))).one_or_none()
        if row is None:
            return NextException(None, has_blocked=False)
        return NextException(None if row.is_blocked else row.id, has_blocked=bool(row.is_blocked))

    async def locate(self, run_id: uuid.UUID, exception_id: uuid.UUID) -> LocatedException | None:
        """Return an item of the run that was left to the project leader, resolved or not.

        ``None`` for a vote of another run or for a side, and when the slot was excluded.
        """
        vote = AnnotationArbitrationVote
        row = (
            await self._session.execute(
                select(
                    vote.id,
                    vote.assignment_id,
                    _of_slot(TaskAnnotationAssignment.dataset_item_id),
                    _list_position(),
                    vote.item_no,
                    is_unresolved(vote.run_id.expression, vote.id.expression),
                ).where(
                    vote.id == exception_id,
                    # Through a function, which no index serves: the vote is found by its key.
                    func.coalesce(vote.run_id, vote.run_id) == run_id,
                    vote.choice == constant("neither"),
                    has_no_exclusion(vote.assignment_id.expression),
                )
            )
        ).one_or_none()
        return None if row is None else LocatedException(*row[:5], is_open=bool(row[5]))

    async def people(self, exception_id: uuid.UUID) -> UnitPeople:
        """Return who had a part in the unit of an exception; see ``people_of``.

        Raises:
            KeyError: There is no such vote; a fault of the caller.
            RuntimeError: Nobody reviewed the unit or ruled on it; corrupt data.
        """
        return (await self.people_of([exception_id]))[exception_id]

    async def people_of(self, exception_ids: Collection[uuid.UUID]) -> dict[uuid.UUID, UnitPeople]:
        """Return who had a part in the units of some exceptions, with two statements.

        Args:
            exception_ids: The votes, at most a page of them; one that is not there is left out.

        Raises:
            RuntimeError: Nobody reviewed a unit or ruled on it; corrupt data.
        """
        vote, unit, member = AnnotationArbitrationVote, AnnotationReviewUnit, TaskMembership
        if not exception_ids:
            return {}
        rows = (
            await self._session.execute(
                select(vote.id, _author(), unit.reviewer_membership_id, unit.ruled_by_membership_id)
                .select_from(vote)
                .join(unit, unit.assignment_id == vote.assignment_id)
                .where(vote.id.in_(exception_ids))
            )
        ).all()
        parts = {each for row in rows for each in row[1:]}
        users = {
            member_id: user_id
            for member_id, user_id in await self._session.execute(
                select(member.id, member.user_id).where(member.id.in_(parts))
            )
        }
        found = {}
        for vote_id, annotator, reviewer, ruler in rows:
            if reviewer is None or ruler is None:
                raise RuntimeError("a unit that was ruled on has no reviewer or no ruler")
            his = {each: users[each] for each in (annotator, reviewer, ruler)}
            found[vote_id] = UnitPeople(annotator, reviewer, ruler, his)
        return found
