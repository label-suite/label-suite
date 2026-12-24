"""ORM models of an export and the runs it covers (``task_export``, ``task_export_run``)."""

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CHAR,
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime
from app.modules.task.export_rules import (
    EXPORT_FORMATS,
    EXPORT_SCOPES,
    EXPORT_STATUSES,
    EXPORT_TYPES,
)

__all__ = ["TaskExport", "TaskExportRun"]

_FILE_COLUMNS = (
    *("exported_at", "row_count", "original_filename"),
    *("artifact_sha256", "artifact_size_bytes", "expires_at"),
)
"""What an export has as soon as its file is stored, and never before."""


def _allowed(column: str, values: Sequence[str]) -> CheckConstraint:
    """Limit a column to a list; the text must stay equal to the migration's literal."""
    listed = ", ".join(f"'{value}'" for value in values)
    return CheckConstraint(f"{column} IN ({listed})", name=f"{column}_allowed")


def _all(columns: Sequence[str], condition: str) -> str:
    return " AND ".join(f"{column} {condition}" for column in columns)


class TaskExport(Base):
    """One export of a task: what was asked for, and the file that came of it.

    The file is in the private storage and ``artifact_ref`` is its key; ``ready`` without one
    means that the file was deleted. The request never changes, and the columns of the file are
    written once, together with ``ready``; the writers keep to that (design D12). Neither the
    key, the digests nor the conditions may leave the platform or be logged (Hard Rule 6).
    Whether an export is revoked is worked out at every download and stored nowhere.
    """

    __tablename__ = "task_export"
    __table_args__ = (
        UniqueConstraint("task_id", "id", name="uq_task_export_task_id_id"),
        UniqueConstraint(
            "task_id",
            "requested_by_user_id",
            "request_idempotency_key",
            name="uq_task_export_task_id_requester_idempotency_key",
        ),
        _allowed("status", EXPORT_STATUSES),
        _allowed("export_format", EXPORT_FORMATS),
        _allowed("export_type", EXPORT_TYPES),
        _allowed("scope_type", EXPORT_SCOPES),
        CheckConstraint("export_format_version >= 1", name="export_format_version_positive"),
        CheckConstraint("conditions_version >= 1", name="conditions_version_positive"),
        CheckConstraint("row_count >= 0", name="row_count_not_negative"),
        CheckConstraint("artifact_size_bytes >= 0", name="artifact_size_bytes_not_negative"),
        CheckConstraint("expires_at > exported_at", name="expires_after_exported"),
        CheckConstraint(
            "(status = 'processing' AND completed_at IS NULL)"
            " OR (status <> 'processing' AND completed_at IS NOT NULL)",
            name="completed_at_with_status",
        ),
        CheckConstraint(
            f"(status = 'ready' AND {_all(_FILE_COLUMNS, 'IS NOT NULL')})"
            f" OR (status <> 'ready' AND {_all((*_FILE_COLUMNS, 'artifact_ref'), 'IS NULL')})",
            name="file_only_when_ready",
        ),
        CheckConstraint(
            "(status = 'failed' AND failure_code IS NOT NULL)"
            " OR (status <> 'failed' AND failure_code IS NULL)",
            name="failure_code_only_when_failed",
        ),
        {"comment": "Exports of a task: the request, and where the stored file is; no content."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Export identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("task.id", ondelete="RESTRICT"), comment="Task that was exported."
    )
    requested_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that asked for it; every download is authorised anew.",
    )
    requested_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the request was accepted (UTC); an hour later it has failed."
    )
    exported_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the results were read (UTC); set only when ready."
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When it became ready or failed (UTC); NULL while processing."
    )
    status: Mapped[str] = mapped_column(
        String(16), comment="Export status: processing, ready or failed."
    )
    is_background: Mapped[bool] = mapped_column(
        Boolean, comment="Whether a background job makes the file, not the request itself."
    )
    export_format: Mapped[str] = mapped_column(
        String(16), comment="Layout of the file: json or json-min."
    )
    export_format_version: Mapped[int] = mapped_column(
        Integer, comment="Version of the file layout."
    )
    conditions_version: Mapped[int] = mapped_column(
        Integer, comment="Version of the rules conditions_snapshot was checked with."
    )
    conditions_snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True),
        comment="Conditions of the export as asked for; no name, Email or protected content.",
    )
    scope_type: Mapped[str] = mapped_column(
        String(16), comment="What was exported: task (all of it) or annotators (some)."
    )
    export_type: Mapped[str] = mapped_column(
        String(16), comment="Whether filters applied: all or filtered."
    )
    request_idempotency_key: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Retry key of the request, so that sending it again makes one export."
    )
    request_digest: Mapped[str] = mapped_column(
        CHAR(64), comment="Hex SHA-256 of the request, to refuse a used key with new content."
    )
    row_count: Mapped[int | None] = mapped_column(
        Integer, comment="Rows in the file; 0 is a valid export. NULL until ready."
    )
    original_filename: Mapped[str | None] = mapped_column(
        String(255), comment="Name every download gives the file; NULL until ready."
    )
    artifact_ref: Mapped[str | None] = mapped_column(
        String(65), comment="Private storage key of the file, no URL; NULL once it is deleted."
    )
    artifact_sha256: Mapped[str | None] = mapped_column(
        CHAR(64), comment="Hex SHA-256 of the file, checked before every download."
    )
    artifact_size_bytes: Mapped[int | None] = mapped_column(
        BigInteger, comment="Size of the file in bytes; NULL until ready."
    )
    expires_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the downloads end (UTC), 30 days after exported_at."
    )
    source_deleted_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When a deleted source ended the downloads (UTC); written once."
    )
    failure_code: Mapped[str | None] = mapped_column(
        String(64), comment="Safe failure code; set only when failed, never a path or an answer."
    )


class TaskExportRun(Base):
    """A run an export covers, and its place in the ordered list.

    ``task_id`` is repeated on purpose: with it both foreign keys keep the export and the run in
    the same task. The rows go with their export; a run stays as long as an export covers it.
    """

    __tablename__ = "task_export_run"
    __table_args__ = (
        UniqueConstraint("export_id", "position", name="uq_task_export_run_export_id_position"),
        ForeignKeyConstraint(
            ["task_id", "export_id"],
            ["task_export.task_id", "task_export.id"],
            name="fk_task_export_run_task_export",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["task_id", "run_id"],
            ["task_run.task_id", "task_run.id"],
            name="fk_task_export_run_task_run",
            ondelete="RESTRICT",
        ),
        CheckConstraint("position >= 1", name="position_positive"),
        {"comment": "Runs an export covers, in the order of the file."},
    )

    export_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, comment="Export; one of the same task."
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, comment="Run it covers; one of the same task."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task of both; scopes the two composite foreign keys."
    )
    position: Mapped[int] = mapped_column(Integer, comment="Place in the list, from 1.")
