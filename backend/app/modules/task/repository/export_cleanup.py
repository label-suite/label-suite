"""Data access of the daily clean-up of the exports (export-files system-design §每日清理).

It works on the daily job's sync session and never commits. Two runs may overlap: every change
is conditioned on what it found, so the second one finds nothing left to do. Which records are
kept no longer is the opposite of ``export_is_visible``, so what a download does not see and what
is deleted can never differ.
"""

import typing
import uuid
from collections.abc import Collection
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, CursorResult, and_, delete, func, not_, or_, select, update
from sqlalchemy.orm import Session

from app.modules.task.export_rules import overdue_limit
from app.modules.task.models import TaskExport
from app.modules.task.repository.export_conditions import export_is_visible

__all__ = ["StoppedFile", "TaskExportCleanupRepository"]

_BATCH_LENGTH = 32
"""A stored key starts with its batch, 32 hexadecimal digits."""


@dataclass(frozen=True)
class StoppedFile:
    """An export whose downloads have ended and whose file is still there."""

    export_id: uuid.UUID
    task_id: uuid.UUID
    ref: str = field(repr=False)


def _can_be_forgotten(now: datetime) -> ColumnElement[bool]:
    """The record has ended, nobody sees it any more, and it refers to no file."""
    return and_(
        not_(export_is_visible(now)),
        TaskExport.status != "processing",
        TaskExport.artifact_ref.is_(None),
    )


class TaskExportCleanupRepository:
    """Finds and clears what the exports no longer need.

    Args:
        session: The job's session; its transactions belong to the calling service.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def overdue(self, now: datetime, after: uuid.UUID | None, limit: int) -> list[uuid.UUID]:
        """Return exports still processing after their hour, by id, from after ``after``."""
        statement = select(TaskExport.id).where(
            TaskExport.status == "processing", TaskExport.requested_at <= overdue_limit(now)
        )
        if after is not None:
            statement = statement.where(TaskExport.id > after)
        return list(self._session.scalars(statement.order_by(TaskExport.id).limit(limit)))

    def stopped_files(
        self, now: datetime, after: uuid.UUID | None, limit: int
    ) -> list[StoppedFile]:
        """Return the files that expired or whose source is gone, by export id.

        A revoked export is not among them: it may be downloaded again until it expires.
        """
        statement = select(TaskExport.id, TaskExport.task_id, TaskExport.artifact_ref).where(
            TaskExport.artifact_ref.is_not(None),
            or_(TaskExport.expires_at <= now, TaskExport.source_deleted_at.is_not(None)),
        )
        if after is not None:
            statement = statement.where(TaskExport.id > after)
        rows = self._session.execute(statement.order_by(TaskExport.id).limit(limit))
        return [
            StoppedFile(row.id, row.task_id, row.artifact_ref)
            for row in rows
            if row.artifact_ref is not None
        ]

    def clear_file(self, file: StoppedFile) -> bool:
        """Forget a file that was deleted; return whether the record still referred to it."""
        cleared = self._session.execute(
            update(TaskExport)
            .where(TaskExport.id == file.export_id, TaskExport.artifact_ref == file.ref)
            .values(artifact_ref=None)
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", cleared).rowcount) == 1

    def forgotten(self, now: datetime, limit: int) -> list[uuid.UUID]:
        """Return records that are a year old and refer to no file any more."""
        return list(
            self._session.scalars(
                select(TaskExport.id)
                .where(_can_be_forgotten(now))
                .order_by(TaskExport.id)
                .limit(limit)
            )
        )

    def delete(self, export_ids: Collection[uuid.UUID], now: datetime) -> int:
        """Delete such records with their list of runs; return how many there still were."""
        deleted = self._session.execute(
            delete(TaskExport)
            .where(TaskExport.id.in_(export_ids), _can_be_forgotten(now))
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", deleted).rowcount)

    def stored_refs(self, task_ids: Collection[uuid.UUID], batches: Collection[str]) -> set[str]:
        """Return the files in these batches that an export of these tasks refers to.

        A task may have any number of exports, so only these are read: one per batch at most.
        """
        refs = self._session.scalars(
            select(TaskExport.artifact_ref).where(
                TaskExport.task_id.in_(task_ids),
                func.substr(TaskExport.artifact_ref, 1, _BATCH_LENGTH).in_(batches),
            )
        )
        return {ref for ref in refs if ref is not None}
