"""Data access of the exports of a task (export-files system-design §分層與類別).

Every change is an ``UPDATE`` conditioned on the status it may leave, so a change that finds no
row came too late and its caller looks at the record again. Storing a file runs the same steps
for a request and for the worker, on ``TaskExportRepository``: a request gives it its session
through ``AsyncSession.run_sync``. Nothing here commits, and nothing reads what an export holds:
neither the file nor its conditions, but for the worker that makes it.
"""

import typing
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import (
    ColumnElement,
    CursorResult,
    Select,
    Update,
    insert,
    select,
    update,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import constant, dialect_insert
from app.core.permissions import TASK_ROLES, TaskRole
from app.modules.task.export_rules import (
    OVERDUE,
    STORE_FAILED,
    ExportRequest,
    ExportState,
    PendingExport,
    export_state,
    overdue_limit,
)
from app.modules.task.models import Task, TaskExport, TaskExportRun, TaskMembership
from app.modules.task.repository.export_conditions import export_is_revoked, export_is_visible

__all__ = [
    "AsyncTaskExportRepository",
    "ExportFileValues",
    "ExportRow",
    "ExportValues",
    "TaskExportRepository",
]


@dataclass(frozen=True)
class ExportValues:
    """A new export, still processing."""

    export_id: uuid.UUID
    task_id: uuid.UUID
    requested_by_user_id: uuid.UUID
    requested_at: datetime
    request_digest: str = field(repr=False)
    request: ExportRequest = field(repr=False)


@dataclass(frozen=True)
class ExportFileValues:
    """What a record gets once the file is stored."""

    exported_at: datetime
    expires_at: datetime
    row_count: int
    original_filename: str = field(repr=False)
    artifact_ref: str = field(repr=False)
    artifact_sha256: str = field(repr=False)
    artifact_size_bytes: int


@dataclass(frozen=True)
class ExportRow:
    """A record without its conditions, and whether it was revoked when it was read.

    Attributes are the columns of ``task_export``; ``is_revoked`` is ``export_is_revoked()``.
    """

    id: uuid.UUID
    task_id: uuid.UUID
    requested_by_user_id: uuid.UUID
    requested_at: datetime
    status: str
    export_format: str
    row_count: int | None
    expires_at: datetime | None
    source_deleted_at: datetime | None
    failure_code: str | None
    request_digest: str = field(repr=False)
    original_filename: str | None = field(repr=False)
    artifact_ref: str | None = field(repr=False)
    artifact_sha256: str | None = field(repr=False)
    artifact_size_bytes: int | None
    is_revoked: bool

    def state(self, now: datetime) -> ExportState:
        """Return what the record means at ``now``."""
        return export_state(
            status=self.status,
            requested_at=self.requested_at,
            expires_at=self.expires_at,
            source_deleted_at=self.source_deleted_at,
            is_revoked=self.is_revoked,
            now=now,
        )


def _changed(result: object) -> bool:
    return int(typing.cast("CursorResult[Any]", result).rowcount) == 1


_ROW_COLUMNS = (
    TaskExport.id,
    TaskExport.task_id,
    TaskExport.requested_by_user_id,
    TaskExport.requested_at,
    TaskExport.status,
    TaskExport.export_format,
    TaskExport.row_count,
    TaskExport.expires_at,
    TaskExport.source_deleted_at,
    TaskExport.failure_code,
    TaskExport.request_digest,
    TaskExport.original_filename,
    TaskExport.artifact_ref,
    TaskExport.artifact_sha256,
    TaskExport.artifact_size_bytes,
)


def _rows() -> Select[Any]:
    """Select records as they are now, with the answer whether each is revoked."""
    columns: tuple[Any, ...] = _ROW_COLUMNS
    return select(*columns, export_is_revoked().label("is_revoked"))


def _row(found: Any) -> ExportRow | None:
    return None if found is None else ExportRow(**found._mapping)


def _change(export_id: uuid.UUID, *conditions: ColumnElement[bool], **values: Any) -> Update:
    """Change a record that is still processing, while ``conditions`` hold as well."""
    return (
        update(TaskExport)
        .where(TaskExport.id == export_id, TaskExport.status == "processing", *conditions)
        .values(**values)
        .execution_options(synchronize_session=False)
    )


class AsyncTaskExportRepository:
    """Begins exports and finds them on a request's async session; never commits.

    Args:
        session: The async session; its transaction belongs to the caller.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, values: ExportValues) -> bool:
        """Add a new export unless its retry key is used; on PostgreSQL wait for who adds it.

        Returns:
            Whether it was added; its runs are added by ``add_runs``.
        """
        request = values.request
        added = await self._session.scalar(
            dialect_insert(self._session, TaskExport)
            .values(
                id=values.export_id,
                task_id=values.task_id,
                requested_by_user_id=values.requested_by_user_id,
                requested_at=values.requested_at,
                status="processing",
                is_background=request.is_background,
                export_format=request.export_format,
                export_format_version=request.export_format_version,
                conditions_version=request.conditions_version,
                conditions_snapshot=dict(request.conditions_snapshot),
                scope_type=request.scope_type,
                export_type=request.export_type,
                request_idempotency_key=request.idempotency_key,
                request_digest=values.request_digest,
            )
            .on_conflict_do_nothing(
                index_elements=[
                    TaskExport.task_id,
                    TaskExport.requested_by_user_id,
                    TaskExport.request_idempotency_key,
                ]
            )
            .returning(TaskExport.id)
        )
        return added is not None

    async def add_runs(self, values: ExportValues) -> None:
        """Add the runs of an export that was just added, in their order.

        Raises:
            sqlalchemy.exc.IntegrityError: A run is not one of the export's task.
        """
        await self._session.execute(
            insert(TaskExportRun),
            [
                {
                    "export_id": values.export_id,
                    "run_id": run_id,
                    "task_id": values.task_id,
                    "position": position,
                }
                for position, run_id in enumerate(values.request.run_ids, start=1)
            ],
        )

    async def by_key(self, values: ExportValues) -> ExportRow:
        """Return the export the retry key of ``values`` belongs to.

        Raises:
            sqlalchemy.exc.NoResultFound: There is none; the clean-up has just deleted it.
        """
        found = await self._session.execute(
            _rows().where(
                TaskExport.task_id == values.task_id,
                TaskExport.requested_by_user_id == values.requested_by_user_id,
                TaskExport.request_idempotency_key == values.request.idempotency_key,
            )
        )
        return ExportRow(**found.one()._mapping)

    async def find(
        self, task_id: uuid.UUID, export_id: uuid.UUID, now: datetime
    ) -> ExportRow | None:
        """Return an export of the task that is still visible, or ``None``."""
        found = await self._session.execute(
            _rows().where(
                TaskExport.id == export_id, TaskExport.task_id == task_id, export_is_visible(now)
            )
        )
        return _row(found.one_or_none())

    async def archived_task_roles(
        self, task_id: uuid.UUID, user_id: uuid.UUID
    ) -> frozenset[TaskRole]:
        """Return the active roles the account has in the task if it is archived.

        They have no effect: this only explains a refusal. A task that does not exist, or is
        not archived, has none.
        """
        stored = set(
            await self._session.scalars(
                select(TaskMembership.task_role)
                .join(Task, Task.id == TaskMembership.task_id)
                .where(
                    Task.id == task_id,
                    Task.archived_at.is_not(None),
                    TaskMembership.user_id == user_id,
                    TaskMembership.membership_status == constant("active"),
                )
            )
        )
        return frozenset(role for role in TASK_ROLES if role in stored)

    async def lock(self, export_id: uuid.UUID) -> None:
        """Wait for whoever changes the export, and keep others from it until the commit."""
        await self._session.execute(
            update(TaskExport)
            .where(TaskExport.id == export_id)
            .values(status=TaskExport.status)
            .execution_options(synchronize_session=False)
        )

    async def stop_source_deleted(
        self, task_id: uuid.UUID, export_id: uuid.UUID, at: datetime
    ) -> ExportRow | None:
        """Write once that the source is gone; return the record, or ``None`` if nothing was."""
        stopped = await self._session.execute(
            update(TaskExport)
            .where(
                TaskExport.id == export_id,
                TaskExport.task_id == task_id,
                TaskExport.source_deleted_at.is_(None),
            )
            .values(source_deleted_at=at)
            .execution_options(synchronize_session=False)
        )
        if not _changed(stopped):
            return None
        found = await self._session.execute(_rows().where(TaskExport.id == export_id))
        return _row(found.one())


class TaskExportRepository:
    """Ends exports on a sync session, a request's or the worker's; never commits.

    Args:
        session: The session; its transactions belong to the calling service.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def read(self, export_id: uuid.UUID) -> ExportRow | None:
        """Return a record, or ``None`` when there is none; a caller checks whose it is."""
        return _row(self._session.execute(_rows().where(TaskExport.id == export_id)).one_or_none())

    def pending(self, export_id: uuid.UUID) -> PendingExport:
        """Return what an export was asked to hold.

        Raises:
            sqlalchemy.exc.NoResultFound: There is no such export.
        """
        export = self._session.scalars(select(TaskExport).where(TaskExport.id == export_id)).one()
        runs = self._session.scalars(
            select(TaskExportRun.run_id)
            .where(TaskExportRun.export_id == export_id)
            .order_by(TaskExportRun.position)
        )
        return PendingExport(
            export_id=export.id,
            task_id=export.task_id,
            requested_by_user_id=export.requested_by_user_id,
            requested_at=export.requested_at,
            request=ExportRequest(
                idempotency_key=export.request_idempotency_key,
                is_background=export.is_background,
                export_format=export.export_format,
                export_format_version=export.export_format_version,
                conditions_version=export.conditions_version,
                conditions_snapshot=export.conditions_snapshot,
                export_type=export.export_type,
                scope_type=export.scope_type,
                run_ids=tuple(runs),
            ),
        )

    def complete(self, export_id: uuid.UUID, file: ExportFileValues, at: datetime) -> bool:
        """Make an export ready that is still processing and not overdue.

        Returns:
            Whether it was; if not, someone else ended it or its hour is over.
        """
        statement = _change(
            export_id,
            TaskExport.requested_at > overdue_limit(at),
            status="ready",
            completed_at=at,
            exported_at=file.exported_at,
            expires_at=file.expires_at,
            row_count=file.row_count,
            original_filename=file.original_filename,
            artifact_ref=file.artifact_ref,
            artifact_sha256=file.artifact_sha256,
            artifact_size_bytes=file.artifact_size_bytes,
        )
        return _changed(self._session.execute(statement))

    def fail(self, export_id: uuid.UUID, code: str, at: datetime) -> bool:
        """Fail an export that is still processing and not overdue; return whether it was."""
        return self._fail(export_id, code, at, TaskExport.requested_at > overdue_limit(at))

    def fail_storing(self, export_id: uuid.UUID, at: datetime) -> bool:
        """Fail an export whose file could not be stored, however long it has been processing.

        On PostgreSQL this waits for a commit whose outcome its session never learnt. When it
        changes the record, that commit is certain not to have been applied.
        """
        return self._fail(export_id, STORE_FAILED, at)

    def fail_overdue(self, export_id: uuid.UUID, at: datetime) -> bool:
        """Fail an export that has been processing for an hour; return whether it was one."""
        return self._fail(export_id, OVERDUE, at, TaskExport.requested_at <= overdue_limit(at))

    def _fail(
        self, export_id: uuid.UUID, code: str, at: datetime, *conditions: ColumnElement[bool]
    ) -> bool:
        statement = _change(
            export_id, *conditions, status="failed", failure_code=code, completed_at=at
        )
        return _changed(self._session.execute(statement))
