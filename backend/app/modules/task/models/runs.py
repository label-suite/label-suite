"""ORM model of one published dry run or official run (``task_run``)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CHAR,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.modules.task.work_states import RUN_TYPES

__all__ = ["TaskRun"]

_OFFICIAL = "run_type = 'official_run'"


class TaskRun(Base):
    """One publication: a dry run of a round, or the task's one official run.

    A dry run belongs to a trial round; the official run has none, and a task has at most
    one (the partial unique index ``ix_task_run_task_id_official``). A retried publication
    is recognised by its idempotency key: per round for a dry run, per task for the official
    run, because a NULL round never collides in a plain unique key. Each run has its own
    sample snapshot. ``(task_id, id)`` and ``(id, task_run_cycle_id)`` are unique so its
    items, slots and scoring jobs can point at a run of their own task and cycle.
    """

    __tablename__ = "task_run"
    __table_args__ = (
        UniqueConstraint("task_id", "id", name="uq_task_run_task_id_id"),
        UniqueConstraint("id", "task_run_cycle_id", name="uq_task_run_id_cycle_id"),
        UniqueConstraint("sample_snapshot_id", name="uq_task_run_sample_snapshot_id"),
        UniqueConstraint(
            "trial_round_id",
            "publication_idempotency_key",
            name="uq_task_run_trial_round_id_publication_key",
        ),
        Index(
            "ix_task_run_task_id_official_publication_key",
            "task_id",
            "publication_idempotency_key",
            unique=True,
            postgresql_where=text(_OFFICIAL),
            sqlite_where=text(_OFFICIAL),
        ),
        Index(
            "ix_task_run_task_id_official",
            "task_id",
            unique=True,
            postgresql_where=text(_OFFICIAL),
            sqlite_where=text(_OFFICIAL),
        ),
        ForeignKeyConstraint(
            ["task_id", "task_run_cycle_id"],
            ["task_run_cycle.task_id", "task_run_cycle.id"],
            name="fk_task_run_task_run_cycle",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "trial_round_id"],
            ["task_trial_round.task_id", "task_trial_round.id"],
            name="fk_task_run_task_trial_round",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "guideline_version_id"],
            ["task_guideline_version.task_id", "task_guideline_version.id"],
            name="fk_task_run_guideline_version",
            ondelete="RESTRICT",
        ),
        # Built from RUN_TYPES; the text must stay equal to the migration's literal.
        CheckConstraint(
            "run_type IN (" + ", ".join(f"'{run_type}'" for run_type in RUN_TYPES) + ")",
            name="run_type_allowed",
        ),
        CheckConstraint(
            "run_type <> 'official_run' OR trial_round_id IS NULL", name="official_without_round"
        ),
        CheckConstraint("item_count >= 1", name="item_count_positive"),
        {"comment": "Published dry runs and official runs; at most one official run per task."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Run identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task the run belongs to; scopes the composite foreign keys."
    )
    task_run_cycle_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Publication cycle of the run; a cycle of the same task."
    )
    run_type: Mapped[str] = mapped_column(
        String(16), comment="Annotation stage the run publishes: dry_run or official_run."
    )
    trial_round_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Dry-run round of the run; NULL for the official run."
    )
    sample_snapshot_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "task_sample_snapshot.id",
            ondelete="RESTRICT",
            name="fk_task_run_sample_snapshot_id_task_sample_snapshot",
        ),
        comment="Selection snapshot of this run; a snapshot belongs to one run only.",
    )
    guideline_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Guideline version of the run; a version of the same task."
    )
    item_count: Mapped[int] = mapped_column(
        Integer, comment="Number of items in the run; at least 1."
    )
    publication_idempotency_key: Mapped[str] = mapped_column(
        String, comment="Retry key of the publication request, so a retry publishes once."
    )
    publication_request_digest: Mapped[str] = mapped_column(
        CHAR(64),
        comment="Hex SHA-256 of the publication request, to reject a reused key with new content.",
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT", name="fk_task_run_created_by_user_id_users"),
        comment="Account that published the run.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the run was published (UTC)."
    )
