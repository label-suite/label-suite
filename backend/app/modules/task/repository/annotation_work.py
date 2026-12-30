"""Data access of the annotation work (repository layer; submission-tables design D6-D8).

Only slots of runs whose cycle is still open count as held work: a closed cycle is
history. Releasing a lapsed annotator's work is three statements in the member change's
transaction, in the global lock order ``task`` -> ``task_membership`` ->
``task_annotation_assignment`` (by ``id``) -> ``annotation_record``:
``lock_held_assignments`` takes the slots' row locks first, so ``abandon_drafts`` and
``release_unsubmitted``, each a new statement with a new snapshot on PostgreSQL, see a
submission committed while the lock was awaited. SQLite emits no ``FOR UPDATE``; its
database write lock serializes the writers. ``open_annotation_counts`` counts each
membership's held slots that have no submitted record and were not excluded;
``current_record`` reads an annotator's own live record of a slot, ``submitted_record`` what a
reviewer reviews. Writing an answer is in
``annotation_writes``. Nothing here commits: the caller owns the transaction.
"""

import typing
import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, CursorResult, Select, and_, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRun,
    TaskRunCycle,
)
from app.modules.task.work_states import ANNOTATION_RECORD_STATUSES, AnnotationRecordStatus

__all__ = [
    "AnnotationRecordRow",
    "AnnotationWorkRepository",
]


@dataclass(frozen=True)
class AnnotationRecordRow:
    """One annotator's live record of a slot, without the note no screen shows.

    Attributes:
        id: The record.
        author_membership_id: The annotator membership that wrote it.
        status: ``saved`` or ``submitted``; an abandoned record is never read as current.
        answer_payload: The answer.
        version: The optimistic lock version.
        saved_at: When it was last saved.
        submitted_at: When it was submitted; ``None`` for a draft.
    """

    id: uuid.UUID
    author_membership_id: uuid.UUID
    status: AnnotationRecordStatus
    answer_payload: dict[str, Any]
    version: int
    saved_at: datetime
    submitted_at: datetime | None


def _record_status(value: str) -> AnnotationRecordStatus:
    for status in ANNOTATION_RECORD_STATUSES:
        if status == value:
            return status
    raise ValueError("a stored record status is not one of the three")


_RecordColumns = tuple[uuid.UUID, uuid.UUID, str, dict[str, Any], int, datetime, datetime | None]
"""The columns of ``_record_rows``, in the order of ``AnnotationRecordRow``."""


def _record_rows() -> Select[*_RecordColumns]:
    """Select what ``AnnotationRecordRow`` has of a record."""
    return select(
        AnnotationRecord.id,
        AnnotationRecord.author_membership_id,
        AnnotationRecord.status,
        AnnotationRecord.answer_payload,
        AnnotationRecord.version,
        AnnotationRecord.saved_at,
        AnnotationRecord.submitted_at,
    )


def _open_runs(task_id: uuid.UUID) -> Select[uuid.UUID]:
    """The task's runs whose cycle is not closed."""
    return (
        select(TaskRun.id)
        .join(
            TaskRunCycle,
            and_(
                TaskRunCycle.task_id == TaskRun.task_id,
                TaskRunCycle.id == TaskRun.task_run_cycle_id,
            ),
        )
        .where(TaskRun.task_id == task_id, TaskRunCycle.closed_at.is_(None))
    )


def _held_by(task_id: uuid.UUID, membership_id: uuid.UUID) -> ColumnElement[bool]:
    """The task's slots in an open cycle assigned to ``membership_id``."""
    return and_(
        TaskAnnotationAssignment.task_id == task_id,
        TaskAnnotationAssignment.assignee_membership_id == membership_id,
        TaskAnnotationAssignment.task_run_id.in_(_open_runs(task_id)),
    )


def _rowcount(result: object) -> int:
    return int(typing.cast("CursorResult[Any]", result).rowcount)


def _submitted() -> ColumnElement[bool]:
    """The slot of the enclosing statement has a submitted record.

    The task is not compared and that the record is not abandoned is, although it follows: without
    statistics a database would search the whole task for every slot
    (``slot_states.join_slot_state``).
    """
    return exists().where(
        AnnotationRecord.run_id == TaskAnnotationAssignment.task_run_id,
        AnnotationRecord.assignment_id == TaskAnnotationAssignment.id,
        AnnotationRecord.status == constant("submitted"),
        AnnotationRecord.status != constant("abandoned"),
    )


def _excluded() -> ColumnElement[bool]:
    """The slot of the enclosing statement was excluded."""
    return exists().where(TaskAnnotationExclusion.assignment_id == TaskAnnotationAssignment.id)


class AnnotationWorkRepository:
    """Reads and writes the annotation work of one task; never commits.

    Args:
        session: The async session of the current request or member change.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def lock_held_assignments(
        self, task_id: uuid.UUID, membership_id: uuid.UUID
    ) -> list[uuid.UUID]:
        """Lock the membership's slots in an open cycle, in ``id`` order.

        On PostgreSQL this waits for any transaction holding one of the slots, such as a
        submission, and takes the row locks in ascending ``id`` so two lockers of several
        slots cannot deadlock; SQLite adds no clause.

        Args:
            task_id: The task.
            membership_id: The lapsed membership.

        Returns:
            The locked slots' ids, ascending.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        rows = await self._session.scalars(
            select(TaskAnnotationAssignment.id)
            .where(_held_by(task_id, membership_id))
            .order_by(TaskAnnotationAssignment.id)
            .with_for_update(of=TaskAnnotationAssignment)
        )
        return list(rows)

    async def abandon_drafts(
        self, task_id: uuid.UUID, membership_id: uuid.UUID, at: datetime
    ) -> int:
        """Abandon the membership's saved drafts in an open cycle; the author is kept.

        Args:
            task_id: The task.
            membership_id: The lapsed membership, the drafts' author.
            at: The abandoning time; the member change's ``now``.

        Returns:
            How many drafts were abandoned.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(AnnotationRecord)
            .where(
                AnnotationRecord.task_id == task_id,
                AnnotationRecord.author_membership_id == membership_id,
                AnnotationRecord.status == constant("saved"),
                AnnotationRecord.run_id.in_(_open_runs(task_id)),
            )
            .values(status="abandoned", abandoned_at=at)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result)

    async def release_unsubmitted(
        self, task_id: uuid.UUID, membership_id: uuid.UUID, at: datetime
    ) -> int:
        """Unassign the membership's slots in an open cycle that have no submitted record.

        A submitted slot keeps its assignee.

        Args:
            task_id: The task.
            membership_id: The lapsed membership.
            at: The slots' new ``updated_at``; the member change's ``now``.

        Returns:
            How many slots went back to unassigned.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(TaskAnnotationAssignment)
            .where(_held_by(task_id, membership_id), ~_submitted())
            .values(assignee_membership_id=None, updated_at=at)
            .execution_options(synchronize_session=False)
        )
        return _rowcount(result)

    async def open_annotation_counts(
        self, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, int]:
        """Count each membership's slots in an open cycle that are still to be submitted.

        An excluded slot is not: nobody has to do it any more.

        Args:
            task_id: The task.
            membership_ids: The memberships to count; an empty collection reads nothing.

        Returns:
            The count of every membership asked for; zero when it holds no open slot.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        counts = dict.fromkeys(membership_ids, 0)
        if not counts:
            return counts
        rows = await self._session.execute(
            select(TaskAnnotationAssignment.assignee_membership_id, func.count())
            .where(
                TaskAnnotationAssignment.task_id == task_id,
                TaskAnnotationAssignment.assignee_membership_id.in_(list(counts)),
                TaskAnnotationAssignment.task_run_id.in_(_open_runs(task_id)),
                ~_submitted(),
                ~_excluded(),
            )
            .group_by(TaskAnnotationAssignment.assignee_membership_id)
        )
        for membership_id, count in rows:
            if membership_id is not None:
                counts[membership_id] = count
        return counts

    async def current_record(
        self,
        task_id: uuid.UUID,
        run_id: uuid.UUID,
        assignment_id: uuid.UUID,
        membership_id: uuid.UUID,
    ) -> AnnotationRecordRow | None:
        """Return the slot's live record when ``membership_id`` holds the slot and wrote it.

        Args:
            task_id: The task.
            run_id: The slot's run.
            assignment_id: The slot.
            membership_id: The annotator membership reading.

        Returns:
            The record, or ``None`` when the slot is not assigned to the membership, the
            membership has no live record of it, or the only record is abandoned.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return await self._one(
            _record_rows()
            .join(
                TaskAnnotationAssignment,
                (TaskAnnotationAssignment.task_id == AnnotationRecord.task_id)
                & (TaskAnnotationAssignment.task_run_id == AnnotationRecord.run_id)
                & (TaskAnnotationAssignment.id == AnnotationRecord.assignment_id),
            )
            .where(
                AnnotationRecord.task_id == task_id,
                AnnotationRecord.run_id == run_id,
                AnnotationRecord.assignment_id == assignment_id,
                TaskAnnotationAssignment.assignee_membership_id == membership_id,
                AnnotationRecord.author_membership_id == membership_id,
                AnnotationRecord.status != constant("abandoned"),
            )
        )

    async def submitted_record(
        self, run_id: uuid.UUID, assignment_id: uuid.UUID
    ) -> AnnotationRecordRow | None:
        """Return what was submitted for a slot last, whoever holds it now.

        Only ``service/reviewed_answer.py`` uses it, for somebody who reviews the slot.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return await self._one(
            _record_rows().where(
                AnnotationRecord.run_id == run_id,
                AnnotationRecord.assignment_id == assignment_id,
                AnnotationRecord.status == constant("submitted"),
                # As in ``review_units``: SQLite needs it to use the index.
                AnnotationRecord.status != constant("abandoned"),
            )
        )

    async def submitted_payloads(
        self, run_id: uuid.UUID, assignment_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, dict[str, Any]]:
        """Return the submitted answer of each of some slots; one without any is left out.

        Only ``service/reviewed_answer.py`` uses it, like ``submitted_record``. Each answer is
        looked up by its whole key: of a run PostgreSQL has no statistics of it would otherwise read
        every answer.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        record, slot = AnnotationRecord, TaskAnnotationAssignment
        payload = (
            select(record.answer_payload)
            .where(
                record.run_id == slot.task_run_id,
                record.assignment_id == slot.id,
                record.status == constant("submitted"),
                record.status != constant("abandoned"),
            )
            .correlate(slot)
            .scalar_subquery()
        )
        rows = await self._session.execute(
            select(slot.id, payload).where(
                slot.id.in_(assignment_ids),
                # Through a function, which no index serves: the slots are found by their keys.
                func.coalesce(slot.task_run_id, slot.task_run_id) == run_id,
            )
        )
        return {assignment_id: found for assignment_id, found in rows if found is not None}

    async def _one(self, statement: Select[*_RecordColumns]) -> AnnotationRecordRow | None:
        row = (await self._session.execute(statement)).one_or_none()
        if row is None:
            return None
        return AnnotationRecordRow(
            id=row.id,
            author_membership_id=row.author_membership_id,
            status=_record_status(row.status),
            answer_payload=row.answer_payload,
            version=row.version,
            saved_at=row.saved_at,
            submitted_at=row.submitted_at,
        )
