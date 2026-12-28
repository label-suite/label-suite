"""Storing the file of an export, once for a request and for the worker (design D2, D3, D16).

The steps come in this order: ``prepare`` looks at the record and lets go of the connection,
``write`` stores the file with no transaction open, ``finish`` makes the record ready together
with its audit record, and ``settle`` keeps or deletes the file. ``TaskExportService`` runs the
two that use the database on its async session through ``run_sync`` and the two that use the
storage in a thread; ``TaskExportWorkerService`` runs all four as they are.

An export is never ready without its file. When the last commit fails, the record itself says
whether it was applied: no kind of exception is taken for an answer. No fault carries its cause
along, because the text of a database error holds the values of the statement.
"""

import uuid
from contextlib import suppress
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy.orm import Session

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.clock import Clock
from app.modules.task.export_files import (
    ExportFileNotStoredError,
    ExportFileStore,
    ExportTooLargeError,
    WrittenExport,
    discard_export,
)
from app.modules.task.export_rules import (
    OVERDUE,
    STORE_FAILED,
    TOO_LARGE,
    ExportContent,
    ExportResult,
    PendingExport,
    check_exported_at,
    check_failure_code,
    check_file_name,
    expiry_of,
    is_overdue,
)
from app.modules.task.repository import ExportFileValues, ExportRow, TaskExportRepository

__all__ = [
    "Ending",
    "ExportStoring",
    "StorableExport",
    "StoredFile",
    "TaskExportStoreError",
    "export_audit",
]


class TaskExportStoreError(Exception):
    """The platform could not store an export: a server fault, without its cause.

    The export has failed, or will have an hour after it was asked for.
    """


@dataclass(frozen=True)
class StorableExport:
    """An export that waits for its file, and who stores it."""

    export_id: uuid.UUID
    task_id: uuid.UUID
    export_format: str
    actor: AuditActor = field(repr=False)


@dataclass(frozen=True)
class StoredFile:
    """The file ``write`` stored and what the record will say about it."""

    written: WrittenExport
    values: ExportFileValues


@dataclass(frozen=True)
class Ending:
    """What ``finish`` found out.

    Attributes:
        result: How the export ended; ``None`` when the platform is at fault.
        keep_file: Whether the file stays: a record refers to it, or nobody can tell.
    """

    result: ExportResult | None
    keep_file: bool = False


def export_audit(
    action: str, export: StorableExport | ExportRow, actor: AuditActor, row_count: int | None
) -> AuditEntry:
    """Return the audit entry of an export: its format and number of rows, nothing else."""
    export_id = export.id if isinstance(export, ExportRow) else export.export_id
    return AuditEntry(
        action=action,
        target_type="task_export",
        target_id=str(export_id),
        actor=actor,
        task_id=export.task_id,
        details={"format": export.export_format, "row_count": row_count},
    )


def _result(row: ExportRow, now: datetime) -> ExportResult | None:
    """Return how an export ended, or ``None`` while it is processing."""
    if row.status == "processing":
        if not is_overdue(row.requested_at, now):
            return None
        return ExportResult(row.id, "failed", OVERDUE, row.is_revoked)
    return ExportResult(
        row.id, "ready" if row.status == "ready" else "failed", row.failure_code, row.is_revoked
    )


class ExportStoring:
    """The steps of storing one file. The session given to them holds nothing uncommitted.

    Args:
        files: Where the files go.
        clock: The current UTC time.
    """

    def __init__(self, files: ExportFileStore, clock: Clock) -> None:
        self._files = files
        self._clock = clock

    def load(self, session: Session, export_id: uuid.UUID) -> PendingExport | None:
        """Return what an export was asked to hold, or ``None`` when it has ended.

        Raises:
            ValueError: There is no such export.
        """
        waits = _result(self._read(session, export_id), self._clock()) is None
        pending = TaskExportRepository(session).pending(export_id) if waits else None
        session.rollback()
        return pending

    def fail(self, session: Session, export_id: uuid.UUID, code: str) -> bool:
        """Fail an export for a reason of the producer's; return whether it was processing.

        Raises:
            ValueError: The code is against the rules, or there is no such export.
        """
        check_failure_code(code)
        self._read(session, export_id)
        failed = TaskExportRepository(session).fail(export_id, code, self._clock())
        session.commit()
        return failed

    @staticmethod
    def _read(session: Session, export_id: uuid.UUID) -> ExportRow:
        row = TaskExportRepository(session).read(export_id)
        if row is None:
            session.rollback()
            raise ValueError("no such export")
        return row

    def prepare(
        self, session: Session, export_id: uuid.UUID, content: ExportContent, actor: AuditActor
    ) -> StorableExport | ExportResult:
        """Check that this export may be stored by ``actor``; no transaction is left open.

        Returns:
            The export, or how it ended when it has; its content is not read then.

        Raises:
            ValueError: There is no such export, ``actor`` did not ask for it, or the name or
                the time of the content is against the rules.
        """
        now = self._clock()
        row = self._read(session, export_id)
        session.rollback()
        if actor.user_id != row.requested_by_user_id:
            raise ValueError("the actor is not who asked for the export")
        ended = _result(row, now)
        if ended is not None:
            return ended
        check_file_name(content.file_name)
        check_exported_at(content.exported_at, requested_at=row.requested_at, now=now)
        return StorableExport(row.id, row.task_id, row.export_format, actor)

    def write(self, export: StorableExport, content: ExportContent) -> StoredFile | str:
        """Store the content; blocks for as long as its producer and the disk take.

        Returns:
            The stored file, or the failure code of one that could not be stored.

        Raises:
            ValueError: The number of rows is below zero.
            BaseException: Whatever the producer raised, the same object. Nothing is stored.
        """
        try:
            written = self._files.write(export.task_id, content.file_name, content.chunks)
        except ExportTooLargeError:
            return TOO_LARGE
        except ExportFileNotStoredError:
            return STORE_FAILED
        try:
            row_count = content.row_count()
            if row_count < 0:
                raise ValueError("invalid export content: row_count")
        except BaseException:
            discard_export(written)
            raise
        values = ExportFileValues(
            exported_at=content.exported_at,
            expires_at=expiry_of(content.exported_at),
            row_count=row_count,
            original_filename=content.file_name,
            artifact_ref=written.ref,
            artifact_sha256=written.sha256,
            artifact_size_bytes=written.size,
        )
        return StoredFile(written, values)

    def finish(self, session: Session, export: StorableExport, file: StoredFile | str) -> Ending:
        """End the export: ready with the file and its audit record, or failed with the code."""
        if file == STORE_FAILED:
            return self._after_fault(session, export, None, sent=False)
        sent = False
        exports = TaskExportRepository(session)
        try:
            now = self._clock()
            if isinstance(file, str):
                exports.fail(export.export_id, file, now)
                row = exports.read(export.export_id)
                session.commit()
                return Ending(None if row is None else _result(row, now))
            if not exports.complete(export.export_id, file.values, now):
                session.rollback()
                row = exports.read(export.export_id)
                session.rollback()
                return Ending(None if row is None else _result(row, now))
            AuditRecorder(clock=lambda: now).record(
                session,
                export_audit("task_export.created", export, export.actor, file.values.row_count),
            )
            row = exports.read(export.export_id)
            sent = True
            session.commit()
            return Ending(None if row is None else _result(row, now), keep_file=True)
        except Exception:  # noqa: BLE001 - whatever it was, the record decides what happened
            written = None if isinstance(file, str) else file.written
            return self._after_fault(session, export, written, sent=sent)

    def _after_fault(
        self, session: Session, export: StorableExport, written: WrittenExport | None, *, sent: bool
    ) -> Ending:
        """Fail the export in a transaction of its own, unless it has ended after all.

        Args:
            session: The session, whatever state the fault left it in.
            export: The export.
            written: Its file, if one was stored.
            sent: Whether the commit that makes it ready had been sent.
        """
        with suppress(Exception):
            session.rollback()
        exports = TaskExportRepository(session)
        now = self._clock()
        try:
            if exports.fail_storing(export.export_id, now):
                session.commit()
                return Ending(None)
            row = exports.read(export.export_id)
            session.rollback()
        except Exception:  # noqa: BLE001 - the database is down; the hour ends the export
            with suppress(Exception):
                session.rollback()
            return Ending(None, keep_file=sent)
        if row is None:
            return Ending(None)
        is_ours = written is not None and row.artifact_ref == written.ref
        return Ending(_result(row, now), keep_file=is_ours)

    @staticmethod
    def settle(file: StoredFile | str, ending: Ending) -> ExportResult:
        """Keep or delete the file, as the ending says, and return how the export ended.

        Raises:
            TaskExportStoreError: The platform is at fault.
        """
        if isinstance(file, StoredFile):
            if ending.keep_file:
                file.written.batch.retain()
            else:
                discard_export(file.written)
        if ending.result is None:
            raise TaskExportStoreError
        return ending.result
