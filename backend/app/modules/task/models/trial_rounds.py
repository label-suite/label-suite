"""ORM model of a dry-run round within a publication cycle (``task_trial_round``)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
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
from app.modules.task.work_states import IAA_COMPUTATION_STATUSES

__all__ = ["TaskTrialRound"]


class TaskTrialRound(Base):
    """One dry-run round of a publication cycle, pinned to the guideline version it used.

    Round numbers are unique within the cycle, not the task, so they restart at 1 after the
    task goes back to draft. From the second round on, the prior findings and either a
    guideline change summary or a no-change reason are required; the CHECKs only read this
    row's ``round_no``. ``iaa_computation_status`` says whether the IAA has been computed,
    not whether it passed. ``(task_id, id)`` is unique so a run can point at a round of its
    own task.
    """

    __tablename__ = "task_trial_round"
    __table_args__ = (
        UniqueConstraint("task_id", "id", name="uq_task_trial_round_task_id_id"),
        UniqueConstraint(
            "task_run_cycle_id", "round_no", name="uq_task_trial_round_cycle_id_round_no"
        ),
        ForeignKeyConstraint(
            ["task_id", "task_run_cycle_id"],
            ["task_run_cycle.task_id", "task_run_cycle.id"],
            name="fk_task_trial_round_task_run_cycle",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "guideline_version_id"],
            ["task_guideline_version.task_id", "task_guideline_version.id"],
            name="fk_task_trial_round_guideline_version",
            ondelete="RESTRICT",
        ),
        CheckConstraint("round_no >= 1", name="round_no_positive"),
        CheckConstraint("sampling_value >= 1", name="sampling_value_positive"),
        CheckConstraint(
            "round_no = 1 OR prior_round_findings IS NOT NULL", name="prior_findings_required"
        ),
        CheckConstraint(
            "round_no = 1 OR guideline_change_summary IS NOT NULL OR no_change_reason IS NOT NULL",
            name="guideline_change_required",
        ),
        # Built from IAA_COMPUTATION_STATUSES; the text must stay equal to the migration's.
        CheckConstraint(
            "iaa_computation_status IN ("
            + ", ".join(f"'{status}'" for status in IAA_COMPUTATION_STATUSES)
            + ")",
            name="iaa_status_allowed",
        ),
        {"comment": "Dry-run rounds of a publication cycle, numbered from 1 within the cycle."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Dry-run round identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task the round belongs to; scopes the composite foreign keys."
    )
    task_run_cycle_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Publication cycle the round belongs to; a cycle of the same task."
    )
    round_no: Mapped[int] = mapped_column(
        Integer, comment="Round number within the cycle; starts at 1 and is published once."
    )
    guideline_version_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Guideline version pinned when the round was published; same task."
    )
    sampling_value: Mapped[int] = mapped_column(
        Integer, comment="Number of items actually selected for the round."
    )
    prior_round_findings: Mapped[str | None] = mapped_column(
        Text, comment="Findings of the previous round; required from the second round on."
    )
    guideline_change_summary: Mapped[str | None] = mapped_column(
        Text, comment="What changed in the guideline since the previous round; NULL if none."
    )
    no_change_reason: Mapped[str | None] = mapped_column(
        Text, comment="Why the guideline did not change; NULL when a change summary is given."
    )
    iaa_computation_status: Mapped[str] = mapped_column(
        String(16),
        default="pending",
        server_default=text("'pending'"),
        comment="Whether the round's IAA is computed: pending, done or failed.",
    )
    created_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "users.id", ondelete="RESTRICT", name="fk_task_trial_round_created_by_user_id_users"
        ),
        comment="Account that published the round.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the round was published (UTC)."
    )
    completed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime,
        comment="When the round ended and moved to awaiting IAA confirmation (UTC); NULL before.",
    )
