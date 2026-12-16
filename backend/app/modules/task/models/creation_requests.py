"""ORM model of a task creation request kept for replays (``task_creation_request``)."""

import uuid
from datetime import datetime

from sqlalchemy import CHAR, CheckConstraint, ForeignKey, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["TaskCreationRequest"]


class TaskCreationRequest(Base):
    """One successful task creation, kept so a replay of it returns the same task.

    Written in the same transaction as the task. Within the replay window the same account
    sending the same idempotency key gets the original task when the request digest is
    equal and a conflict when it differs. A row is never changed; once expired it is
    deleted in the transaction that creates a new task with the same key. No endpoint
    returns its content.
    """

    __tablename__ = "task_creation_request"
    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "idempotency_key",
            name="uq_task_creation_request_user_id_idempotency_key",
        ),
        UniqueConstraint("task_id", name="uq_task_creation_request_task_id"),
        CheckConstraint("expires_at > created_at", name="expires_after_created"),
        {"comment": "Successful task creations kept for replays, one row per created task."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Creation request identifier."
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that sent the request.",
    )
    idempotency_key: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        comment="Browser-made key shared by every send of one creation; unique per account.",
    )
    request_digest: Mapped[str] = mapped_column(
        CHAR(64), comment="SHA-256 of the normalised request content and attachments."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task.id", ondelete="RESTRICT"),
        comment="Task the request created; at most one row per task.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the request was accepted (UTC)."
    )
    expires_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        comment="When the replay guarantee ends (UTC); later than created_at.",
    )
