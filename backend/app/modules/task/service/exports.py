"""Beginning, storing and ending the exports of a task in a request (export-files design D1-D3).

What an export holds is made by whoever calls this; neither the content nor the conditions are
read here. Every method owns its transactions: the session must hold nothing uncommitted.
"""

import uuid

from anyio import to_thread
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditRecorder
from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.permissions import PermissionKey
from app.modules.task.errors import TaskExportConflictError
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import (
    ExportContent,
    ExportRequest,
    ExportResult,
    ExportTicket,
    check_request,
    request_digest,
)
from app.modules.task.repository import AsyncTaskExportRepository, ExportValues
from app.modules.task.service.export_storing import ExportStoring, export_audit

__all__ = ["TaskExportService"]


class TaskExportService:
    """Keeps the exports of a task, on a request's session.

    Args:
        db: The request's session; written and committed.
        files: The store of the files.
        clock: The current UTC time.
    """

    def __init__(self, db: AsyncSession, files: ExportFileStore, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._clock = clock
        self._exports = AsyncTaskExportRepository(db)
        self._storing = ExportStoring(files, clock)

    async def begin(self, grant: AccessGrant, request: ExportRequest) -> ExportTicket:
        """Record an export as processing, or find the one its retry key already made.

        Args:
            grant: What the check of "export the data" of this task returned just now.
            request: What to export. The key belongs to one person in one task; an export that
                failed keeps it, so pressing the button again needs a new one.

        Returns:
            The export and its present state.

        Raises:
            ValueError: The grant is for another permission, or the request is against the
                rules; the message names the field.
            TaskExportConflictError: The key was used with other content.
        """
        if grant.key is not PermissionKey.DATASET_EXPORT or grant.task_id is None:
            raise ValueError("the grant is not for the permission to export")
        check_request(request)
        now = self._clock()
        values = ExportValues(
            export_id=uuid.uuid4(),
            task_id=grant.task_id,
            requested_by_user_id=grant.principal.user_id,
            requested_at=now,
            request_digest=request_digest(request),
            request=request,
        )
        if await self._exports.add(values):
            try:
                await self._exports.add_runs(values)
            except IntegrityError:
                await self._db.rollback()
                raise ValueError("invalid export request: run_ids") from None
            await self._db.commit()
            return ExportTicket(values.export_id, created=True, state="processing")
        existing = await self._exports.by_key(values)
        await self._db.rollback()
        if existing.request_digest != values.request_digest:
            raise TaskExportConflictError
        return ExportTicket(existing.id, created=False, state=existing.state(now))

    async def store(
        self, export_id: uuid.UUID, content: ExportContent, actor: AuditActor
    ) -> ExportResult:
        """Store the file of an export and make it ready; the content is read in a thread.

        Args:
            export_id: An export that was begun; one that has ended is returned as it is.
            content: The file.
            actor: Who asked for the export, with his present system role.

        Returns:
            How it ended: ready, or failed because the file is too large, the hour is over or
            somebody else failed it.

        Raises:
            ValueError: There is no such export, somebody else asked for it, or the content is
                against the rules. The export stays as it was.
            TaskExportStoreError: The storage or the database is at fault.
            BaseException: What the producer raised, unchanged; the export stays processing and
                can be stored again.
        """
        found = await self._db.run_sync(self._storing.prepare, export_id, content, actor)
        if isinstance(found, ExportResult):
            return found
        file = await to_thread.run_sync(self._storing.write, found, content)
        ending = await self._db.run_sync(self._storing.finish, found, file)
        return await to_thread.run_sync(self._storing.settle, file, ending)

    async def fail(self, export_id: uuid.UUID, code: str) -> bool:
        """Fail an export for a reason of the producer's; return whether it was processing.

        Raises:
            ValueError: The code is no identifier, or there is no such export.
        """
        return await self._db.run_sync(self._storing.fail, export_id, code)

    async def stop_source_deleted(
        self, task_id: uuid.UUID, export_id: uuid.UUID, actor: AuditActor
    ) -> bool:
        """End the downloads of an export for good, because its source was deleted.

        It takes effect at once, whatever state the export is in, and cannot be undone.

        Args:
            task_id: The task.
            export_id: The export.
            actor: Who caused it, or the system.

        Returns:
            Whether this call did it: not when it was done before, nor for an export the task
            does not have.
        """
        now = self._clock()
        row = await self._exports.stop_source_deleted(task_id, export_id, now)
        if row is None:
            await self._db.rollback()
            return False
        AuditRecorder(clock=lambda: now).record(
            self._db, export_audit("task_export.source_deleted", row, actor, row.row_count)
        )
        await self._db.commit()
        return True
