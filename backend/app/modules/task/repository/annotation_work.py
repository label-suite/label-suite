"""Data access of the annotation work (repository layer; submission-tables design D6-D8).

``current_record`` reads an annotator's own live record of a slot. Nothing here commits:
the caller owns the transaction.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationRecord, TaskAnnotationAssignment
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


class AnnotationWorkRepository:
    """Reads and writes the annotation work of one task; never commits.

    Args:
        session: The async session of the current request or member change.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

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
