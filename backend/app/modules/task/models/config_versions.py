"""ORM model of an immutable task configuration version (``task_config_version``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CHAR,
    JSON,
    CheckConstraint,
    ForeignKey,
    Integer,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["TaskConfigVersion"]


class TaskConfigVersion(Base):
    """One complete configuration snapshot of a task; a row is never changed.

    Saving a configuration writes a new row with the next ``version_no``. The task
    configuration lives in ``config_payload`` (JSONB on PostgreSQL, JSON text on SQLite),
    so a new task type needs no new column (Hard Rule 5). ``(task_id, id)`` is unique so
    ``task`` can point at a version of its own through a composite foreign key.
    """

    __tablename__ = "task_config_version"
    __table_args__ = (
        UniqueConstraint("task_id", "version_no", name="uq_task_config_version_task_id_version_no"),
        UniqueConstraint("task_id", "id", name="uq_task_config_version_task_id_id"),
        CheckConstraint("version_no >= 1", name="version_no_positive"),
        {"comment": "Immutable configuration snapshots of a task, one row per version."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Configuration version identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task.id", ondelete="RESTRICT"),
        comment="Task this version belongs to.",
    )
    version_no: Mapped[int] = mapped_column(
        Integer, comment="Version number within the task; starts at 1 and goes up by one."
    )
    config_payload: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        comment="Complete task configuration; its shape is driven by the output-type settings.",
    )
    content_digest: Mapped[str] = mapped_column(
        CHAR(64), comment="Digest of the configuration, to tell whether it really changed."
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the version was saved (UTC)."
    )
