"""ORM model of a task (``task``), first batch of columns (data-table-dictionary §五).

Only the nine columns that the task list, deleting a draft task and task-scoped
authorization need are mapped; the other columns of the dictionary's target shape land with
the tables they depend on.
"""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.task.statuses import TASK_STATUSES

__all__ = ["Task"]


class Task(Base):
    """A task: its current name, status, configuration pointer and archive state (``task``).

    The task and its first configuration version are written in one transaction:
    ``(id, current_config_version_id)`` is a composite foreign key to
    ``task_config_version(task_id, id)``, checked on commit (``DEFERRABLE INITIALLY
    DEFERRED``), so the current version always exists and belongs to this task. It is
    declared with ``use_alter`` because the two tables refer to each other. No relationship
    ties the two models, so the unit of work does not order their inserts: a writer flushes
    the task before adding the version, whose ``task_id`` is checked at once. Archiving is
    reversible and both archive columns are set or cleared together.
    """

    __tablename__ = "task"
    __table_args__ = (
        # Built from TASK_STATUSES; the text must stay equal to the migration's literal
        # (tests/unit/test_check_constraints_match_migrations.py).
        CheckConstraint(
            "status IN (" + ", ".join(f"'{status}'" for status in TASK_STATUSES) + ")",
            name="status_allowed",
        ),
        CheckConstraint("length(name) <= 100", name="name_length"),
        CheckConstraint(
            "(archived_at IS NULL AND archived_by_user_id IS NULL)"
            " OR (archived_at IS NOT NULL AND archived_by_user_id IS NOT NULL)",
            name="archived_pair",
        ),
        ForeignKeyConstraint(
            ["id", "current_config_version_id"],
            ["task_config_version.task_id", "task_config_version.id"],
            use_alter=True,
            deferrable=True,
            initially="DEFERRED",
        ),
        Index("ix_task_updated_at_id", "updated_at", "id"),
        {"comment": "Tasks; holds only the current settings and version pointers."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Task identifier; never edited."
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that created the task; never changes.",
    )
    current_config_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        comment=(
            "Current configuration version; with id, a deferred foreign key to a version "
            "of this same task."
        ),
    )
    name: Mapped[str] = mapped_column(
        String(100), comment="Task name, at most 100 characters; may repeat across tasks."
    )
    status: Mapped[str] = mapped_column(
        String(32), comment="Task status key; changed only by the task state machine."
    )
    archived_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the task was archived (UTC); NULL while not archived."
    )
    archived_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that archived the task; set and cleared together with archived_at.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the task was created (UTC)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        onupdate=utc_now,
        comment="When the task was last changed (UTC); the list sorts by it.",
    )
