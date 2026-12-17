"""Data access of the annotation work (repository layer; submission-tables design D6-D8).

Only slots of runs whose cycle is still open count as held work: a closed cycle is
history. ``open_annotation_counts`` counts each membership's held slots that have no
submitted record; ``current_record`` reads an annotator's own live record of a slot.
Nothing here commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, Select, and_, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunCycle,
)
from app.modules.task.work_states import ANNOTATION_RECORD_STATUSES, AnnotationRecordStatus

__all__ = ["AnnotationRecordRow", "AnnotationWorkRepository"]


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


def _submitted() -> ColumnElement[bool]:
    """The slot of the enclosing statement has a submitted record."""
    return exists().where(
        AnnotationRecord.task_id == TaskAnnotationAssignment.task_id,
        AnnotationRecord.run_id == TaskAnnotationAssignment.task_run_id,
        AnnotationRecord.assignment_id == TaskAnnotationAssignment.id,
        AnnotationRecord.status == "submitted",
    )


class AnnotationWorkRepository:
    """Reads and writes the annotation work of one task; never commits.

    Args:
        session: The async session of the current request or member change.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def open_annotation_counts(
        self, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, int]:
        """Count each membership's slots in an open cycle that have no submitted record.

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
            )
            .group_by(TaskAnnotationAssignment.assignee_membership_id)
        )
        for membership_id, count in rows.tuples():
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
        row = (
            await self._session.execute(
                select(
                    AnnotationRecord.id,
                    AnnotationRecord.author_membership_id,
                    AnnotationRecord.status,
                    AnnotationRecord.answer_payload,
                    AnnotationRecord.version,
                    AnnotationRecord.saved_at,
                    AnnotationRecord.submitted_at,
                )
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
                    AnnotationRecord.status != "abandoned",
                )
            )
        ).one_or_none()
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
