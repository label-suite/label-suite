"""ORM model of a background scoring job (``submission``)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    ForeignKeyConstraint,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.task.work_states import SUBMISSION_STATUSES

__all__ = ["Submission"]


class Submission(Base):
    """One background scoring job of a run: how far it got and whether it succeeded.

    It holds neither the answers nor the results; the results go to the IAA result table.
    The unique key ``(task_run_id, idempotency_key)`` keeps one request from creating two
    jobs, and ``request_digest`` lets the writer reject a reused key with new content. A
    failed job must carry a safe failure code, and a finished one its finishing time.
    ``(task_id, id)`` is unique so later tables can point at a job of their own task.
    """

    __tablename__ = "submission"
    __table_args__ = (
        UniqueConstraint("task_id", "id", name="uq_submission_task_id_id"),
        UniqueConstraint(
            "task_run_id", "idempotency_key", name="uq_submission_task_run_id_idempotency_key"
        ),
        ForeignKeyConstraint(
            ["task_id", "task_run_id"],
            ["task_run.task_id", "task_run.id"],
            name="fk_submission_task_run",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "submitted_by_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_submission_submitted_by_membership",
            ondelete="RESTRICT",
        ),
        # Built from SUBMISSION_STATUSES; the text must stay equal to the migration's literal.
        CheckConstraint(
            "status IN (" + ", ".join(f"'{status}'" for status in SUBMISSION_STATUSES) + ")",
            name="status_allowed",
        ),
        CheckConstraint("status <> 'failed' OR failure_code IS NOT NULL", name="failed_has_code"),
        CheckConstraint(
            "status NOT IN ('done', 'failed') OR finished_at IS NOT NULL",
            name="finished_has_time",
        ),
        {"comment": "Background scoring jobs of runs; no answer and no result is stored here."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Scoring job identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task the job belongs to; scopes the composite foreign keys."
    )
    task_run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Run being scored; a run of the same task."
    )
    submitted_by_membership_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Membership that triggered the job; a membership of the same task."
    )
    idempotency_key: Mapped[str] = mapped_column(
        String, comment="Retry key of the request, so a retry creates one job."
    )
    request_digest: Mapped[str] = mapped_column(
        CHAR(64),
        comment="Hex SHA-256 of the request, to reject a reused key with new content.",
    )
    status: Mapped[str] = mapped_column(
        String(16),
        default="pending",
        server_default=text("'pending'"),
        comment="Job status: pending, running, done or failed.",
    )
    celery_task_id: Mapped[str | None] = mapped_column(
        String, comment="Queue task id of the job; NULL before it is queued."
    )
    failure_code: Mapped[str | None] = mapped_column(
        String(64),
        comment="Safe failure code; required when failed, never a path or an answer.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the job was received (UTC)."
    )
    started_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the worker started computing (UTC); NULL before."
    )
    finished_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the job finished (UTC); required when done or failed."
    )
