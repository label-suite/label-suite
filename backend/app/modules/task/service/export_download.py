"""Opening the file of an export to be downloaded (export-files system-design §下載; D6, D7).

The router has authorised the caller. What is looked at here comes in a fixed order: the record,
why it cannot be downloaded, a place among the few files verified at once, the file. Waiting for
a place and reading a large file take time, so at the end the record is locked, the caller is
authorised once more and the record judged once more, together with the audit record. Only then is
the file handed over: the same open file that was verified. Whoever lost access meanwhile is told
just that, and nothing about the export or its file.

A task that is archived has no effective roles, so its authorisation already ends in "not found".
``archived_refusal`` tells the people who still lead it the real reason instead (spec 03-03-S415).

The log gets one line for each refusal, with the export and a fixed code. It never gets the
caller, the file's name, place or digest, nor an identifier that is none.
"""

import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Annotated, BinaryIO

from anyio import CapacityLimiter, to_thread
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditRecorder
from app.core.auth import Principal
from app.core.authz import AccessGrant, PermissionDeniedError, TaskCells
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db
from app.core.errors import AppError, NotFoundError
from app.modules.task.errors import (
    TaskExportDamagedError,
    TaskExportExpiredError,
    TaskExportFailedError,
    TaskExportNotReadyError,
    TaskExportRevokedError,
    TaskExportSourceDeletedError,
    TaskExportTooLargeError,
)
from app.modules.task.export_files import ExportFileDamagedError, ExportFileStore
from app.modules.task.export_rules import TOO_LARGE, ExportState
from app.modules.task.repository import AsyncTaskExportRepository, ExportRow
from app.modules.task.service.export_storing import export_audit

__all__ = [
    "MAX_CONCURRENT_VERIFICATIONS",
    "AuthorizeAgain",
    "ExportDownload",
    "ReadCells",
    "StillWanted",
    "TaskExportDownloadService",
    "get_export_file_store",
    "get_task_export_download_service",
]

_log = logging.getLogger(__name__)

MAX_CONCURRENT_VERIFICATIONS = 2
"""Files one process reads through at the same time; every other download waits its turn."""

type StillWanted = Callable[[], Awaitable[bool]]
"""Tells whether the client still waits for the file."""

type AuthorizeAgain = Callable[[], Awaitable[AccessGrant]]
"""Does the whole authorisation once more in the same session, or raises its refusal."""

type ReadCells = Callable[[], Awaitable[TaskCells]]
"""Reads the task roles' cells of the permission to export."""

_REFUSALS: dict[ExportState, type[AppError]] = {
    "revoked": TaskExportRevokedError,
    "source_deleted": TaskExportSourceDeletedError,
    "expired": TaskExportExpiredError,
    "processing": TaskExportNotReadyError,
    "failed": TaskExportFailedError,
}


@dataclass(frozen=True)
class ExportDownload:
    """A verified file, open at its beginning; whoever sends it closes it."""

    stream: BinaryIO = field(repr=False)
    file_name: str = field(repr=False)
    byte_size: int


def _parsed(export_id: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(export_id)
    except ValueError:
        return None


class TaskExportDownloadService:
    """Opens exports for one request and records each download it lets through.

    Args:
        db: The request's session, which holds nothing uncommitted.
        files: The store of the files.
        verifications: The places of the files verified at once, one limiter per process.
        clock: The current UTC time.
    """

    def __init__(
        self,
        db: AsyncSession,
        files: ExportFileStore,
        verifications: CapacityLimiter,
        *,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._files = files
        self._verifications = verifications
        self._clock = clock
        self._exports = AsyncTaskExportRepository(db)

    async def open(
        self,
        grant: AccessGrant,
        export_id: str,
        still_wanted: StillWanted,
        authorize_again: AuthorizeAgain,
    ) -> ExportDownload | None:
        """Open the file of an export the caller may have, and record the download.

        Args:
            grant: What the authorisation of this request returned.
            export_id: The identifier as sent.
            still_wanted: Asked once a place is free; nothing is verified for who has left.
            authorize_again: Called once the file is verified and the record is locked.

        Returns:
            The open file, or ``None`` when the client has left.

        Raises:
            NotFoundError: The task has no such export, or it is a year old.
            AppError: Why it cannot be downloaded, or what ``authorize_again`` raised.
            UploadStorageError: The storage cannot be used; that says nothing about the file.
        """
        if grant.task_id is None:
            raise ValueError("the grant is not for a task")
        row = await self._ready(grant.task_id, _parsed(export_id), self._clock())
        await self._db.rollback()
        async with self._verifications:
            if not await still_wanted():
                return None
            stream = await self._verified(row)
        try:
            await self._exports.lock(row.id)
            granted = await authorize_again()
            now = self._clock()
            row = await self._ready(grant.task_id, row.id, now)
            if stream is None or row.original_filename is None or row.artifact_size_bytes is None:
                _log.error("export %s refused: %s", row.id, TaskExportDamagedError.code)
                raise TaskExportDamagedError(already_logged=True)
            actor = AuditActor.user(granted.principal.user_id, granted.principal.role)
            AuditRecorder(clock=lambda: now).record(
                self._db, export_audit("task_export.downloaded", row, actor, row.row_count)
            )
            await self._db.commit()
        except BaseException:
            if stream is not None:
                stream.close()
            await self._db.rollback()
            raise
        return ExportDownload(stream, row.original_filename, row.artifact_size_bytes)

    async def archived_refusal(
        self, principal: Principal, task_id: uuid.UUID, export_id: str, cells: ReadCells
    ) -> AppError | None:
        """Tell why a caller the task was not found for is refused, when it is archived.

        This only chooses between refusals; it never lets anybody through. The task and the
        role come first, so whoever does not lead the task learns nothing, not even through
        what is read. The permission comes before the export: without it nothing about any
        export is told.

        Args:
            principal: The caller.
            task_id: The task as sent.
            export_id: The export as sent.
            cells: Reads the cells of the permission to export; asked only for a leader.

        Returns:
            The refusal to raise, or ``None`` when "not found" is right.
        """
        roles = await self._exports.archived_task_roles(task_id, principal.user_id)
        if "project_leader" not in roles:
            return None
        if not (await cells()).allows(roles):
            return PermissionDeniedError()
        row = await self._visible(task_id, _parsed(export_id), self._clock())
        if row is None:
            return None
        _log.info("export %s refused: %s", row.id, TaskExportRevokedError.code)
        return TaskExportRevokedError()

    async def _ready(
        self, task_id: uuid.UUID, export_id: uuid.UUID | None, now: datetime
    ) -> ExportRow:
        """Return the record as it is at ``now``, or raise the first reason against a download."""
        row = await self._visible(task_id, export_id, now)
        if row is None:
            raise NotFoundError
        state = row.state(now)
        if state == "ready":
            return row
        refusal = _REFUSALS[state]
        if state == "failed" and row.failure_code == TOO_LARGE:
            refusal = TaskExportTooLargeError
        _log.info("export %s refused: %s", row.id, refusal.code)
        raise refusal

    async def _visible(
        self, task_id: uuid.UUID, export_id: uuid.UUID | None, now: datetime
    ) -> ExportRow | None:
        row = None if export_id is None else await self._exports.find(task_id, export_id, now)
        if row is None:
            _log.info("export %s refused: %s", export_id or "malformed", NotFoundError.code)
        return row

    async def _verified(self, row: ExportRow) -> BinaryIO | None:
        """Return the open file, or ``None`` when it is gone or not the one that was stored."""
        ref, sha256, size = row.artifact_ref, row.artifact_sha256, row.artifact_size_bytes
        if ref is None or sha256 is None or size is None:
            return None
        try:
            # A thread of its own: the shared ones stay free for everybody else.
            return await to_thread.run_sync(
                self._files.open_verified,
                row.task_id,
                ref,
                sha256,
                size,
                limiter=CapacityLimiter(1),
            )
        except ExportFileDamagedError:
            return None


def get_export_file_store(request: Request) -> ExportFileStore:
    """FastAPI dependency: the exports in the private storage of the app."""
    settings: Settings = request.app.state.settings
    return ExportFileStore(settings.upload_storage_root)


def get_task_export_download_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    files: Annotated[ExportFileStore, Depends(get_export_file_store)],
) -> TaskExportDownloadService:
    """FastAPI dependency: the service with the places all requests of the process share."""
    return TaskExportDownloadService(db, files, request.app.state.export_verification_limiter)
