"""ORM model of a publication cycle (``task_run_cycle``)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.task.work_states import CYCLE_CLOSE_REASONS

__all__ = ["TaskRunCycle"]

_OPEN = "closed_at IS NULL"


class TaskRunCycle(Base):
    """One publication cycle of a task: the dataset, configuration and seed it is pinned to.

    A task has at most one cycle that is not closed (the partial unique index
    ``ix_task_run_cycle_task_id_open``). Going back to draft closes it as ``rejected`` and the
    next publication opens a new one; finishing the official run closes it as ``completed``.
    After opening, only the three closing columns change, and a cycle is never deleted.
    A version that a cycle publishes cannot be deleted; its foreign key uses ``use_alter`` for
    the reason given at ``Task.dataset_version_id``. ``(task_id, id)`` is unique so the
    rounds, snapshots and runs can point at a cycle of their own task.
    """

    __tablename__ = "task_run_cycle"
    __table_args__ = (
        UniqueConstraint("task_id", "id", name="uq_task_run_cycle_task_id_id"),
        UniqueConstraint("task_id", "cycle_no", name="uq_task_run_cycle_task_id_cycle_no"),
        Index(
            "ix_task_run_cycle_task_id_open",
            "task_id",
            unique=True,
            postgresql_where=text(_OPEN),
            sqlite_where=text(_OPEN),
        ),
        ForeignKeyConstraint(
            ["task_id", "config_version_id"],
            ["task_config_version.task_id", "task_config_version.id"],
            name="fk_task_run_cycle_config_version",
            ondelete="RESTRICT",
        ),
        CheckConstraint("cycle_no >= 1", name="cycle_no_positive"),
        CheckConstraint(
            "(closed_at IS NULL AND close_reason IS NULL)"
            " OR (closed_at IS NOT NULL AND close_reason IS NOT NULL)",
            name="closed_pair",
        ),
        # Built from CYCLE_CLOSE_REASONS; the text must stay equal to the migration's literal.
        CheckConstraint(
            "close_reason IS NULL OR close_reason IN ("
            + ", ".join(f"'{reason}'" for reason in CYCLE_CLOSE_REASONS)
            + ")",
            name="close_reason_allowed",
        ),
        {"comment": "Publication cycles of a task; at most one open per task, never deleted."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Publication cycle identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task.id", ondelete="RESTRICT", name="fk_task_run_cycle_task_id_task"),
        comment="Task the cycle belongs to.",
    )
    cycle_no: Mapped[int] = mapped_column(
        Integer, comment="Cycle number within the task; starts at 1."
    )
    dataset_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "dataset_version.id",
            ondelete="RESTRICT",
            name="fk_task_run_cycle_dataset_version_id_dataset_version",
            use_alter=True,
        ),
        comment="Frozen dataset version the cycle publishes.",
    )
    config_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Configuration version frozen for the cycle; a version of the same task."
    )
    selection_seed: Mapped[str] = mapped_column(
        String, comment="Random seed of the item selection, so it can be replayed."
    )
    selection_algorithm_version: Mapped[str] = mapped_column(
        String, comment="Version of the item selection algorithm, so it can be replayed."
    )
    opened_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the cycle was opened (UTC)."
    )
    closed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the cycle was closed (UTC); NULL while it is open."
    )
    close_reason: Mapped[str | None] = mapped_column(
        String(16),
        comment="Why the cycle closed: rejected (back to draft) or completed; NULL while open.",
    )
    rejection_reason: Mapped[str] = mapped_column(
        Text,
        default="",
        server_default=text("''"),
        comment="Optional reason given when the task went back to draft; empty when none.",
    )
