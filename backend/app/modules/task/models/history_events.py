"""ORM model of the append-only annotation and review history (``annotation_history_event``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime
from app.modules.task.work_states import HISTORY_ACTIONS, SNAPSHOT_ACTIONS

__all__ = ["AnnotationHistoryEvent"]


def _sql_list(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{value}'" for value in values)


_SOURCE_COLUMNS = (
    "annotation_record_id",
    "review_revision_id",
    "arbitration_vote_id",
    "exception_resolution_id",
)


class AnnotationHistoryEvent(Base):
    """One action taken on a slot, by whom, in which role and with what result.

    Rows are only appended: triggers on both tiers refuse to change or delete one, and only
    ``record_history`` adds one. A start without a lead time is a time that could not be
    measured; an event without both follows another event of the same action that has them.
    A migration that rebuilds this table on SQLite must create the triggers again.
    ``event_no`` orders the events of a
    slot when timestamps tie. A submission and a modification must keep ``result_snapshot``;
    Python ``None`` is stored as SQL ``NULL``, so that CHECK rejects it. A ruling writes one
    event per item and keeps one snapshot per output type it changed, which only
    ``record_history`` can check. At most one of the four source columns is set; they carry no
    foreign key. ``account_session_id`` is never guessed from the
    actor or the time.
    """

    __tablename__ = "annotation_history_event"
    __table_args__ = (
        UniqueConstraint(
            "run_id",
            "assignment_id",
            "event_no",
            name="uq_annotation_history_event_run_assignment_event_no",
        ),
        Index("ix_annotation_history_event_occurred_at", "occurred_at"),
        Index("ix_annotation_history_event_account_session_id", "account_session_id"),
        # Finds what one member did with a slot without passing what others did (#1338).
        Index(
            "ix_annotation_history_event_assignment_actor_event_no",
            "assignment_id",
            "actor_membership_id",
            "event_no",
        ),
        ForeignKeyConstraint(
            ["task_id", "run_id", "assignment_id"],
            [
                "task_annotation_assignment.task_id",
                "task_annotation_assignment.task_run_id",
                "task_annotation_assignment.id",
            ],
            name="fk_annotation_history_event_assignment",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "actor_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_history_event_actor_membership",
            ondelete="RESTRICT",
        ),
        CheckConstraint("event_no >= 1", name="event_no_positive"),
        # Built from HISTORY_ACTIONS and SNAPSHOT_ACTIONS; the texts must stay equal
        # to the migration's literals.
        CheckConstraint(f"action IN ({_sql_list(HISTORY_ACTIONS)})", name="action_allowed"),
        CheckConstraint(
            f"action NOT IN ({_sql_list(SNAPSHOT_ACTIONS)}) OR result_snapshot IS NOT NULL",
            name="snapshot_for_answer_changes",
        ),
        CheckConstraint(
            " + ".join(
                f"(CASE WHEN {column} IS NULL THEN 0 ELSE 1 END)" for column in _SOURCE_COLUMNS
            )
            + " <= 1",
            name="one_source_at_most",
        ),
        CheckConstraint("lead_time_ms IS NULL OR lead_time_ms >= 0", name="lead_time_nonnegative"),
        {"comment": "Append-only history of annotation and review actions per slot."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="History event identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task of the slot; first part of the review unit key."
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Run of the slot; second part of the review unit key."
    )
    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Annotation slot acted on; third part of the review unit key."
    )
    event_no: Mapped[int] = mapped_column(
        Integer, comment="Order of the event within the slot; starts at 1."
    )
    actor_membership_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Membership that really took the action; a membership of the same task."
    )
    actor_task_role: Mapped[str] = mapped_column(
        String(24), comment="Task role of the actor when acting, kept as a snapshot."
    )
    account_session_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey(
            "account_session.id",
            ondelete="RESTRICT",
            name="fk_annotation_history_event_account_session",
        ),
        comment="Sign-in session the action was taken in; NULL when unknown, never guessed.",
    )
    action: Mapped[str] = mapped_column(
        String(24), comment="Action taken; one of the eight history actions."
    )
    output_key: Mapped[str | None] = mapped_column(
        String(120), comment="Output type the action concerns; NULL for the whole slot."
    )
    reason: Mapped[str] = mapped_column(
        Text, comment="Reason given for the action; empty when none, always written."
    )
    result_snapshot: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql"),
        comment=(
            "Answer after the action, without source text or dataset fields; always there for "
            "submitted and modified, once per output type of a ruling."
        ),
    )
    started_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime,
        comment=(
            "When timing of the work started (UTC); NULL when an earlier event of the same "
            "action has it."
        ),
    )
    lead_time_ms: Mapped[int | None] = mapped_column(
        Integer,
        comment="Visible-page time spent, in milliseconds; NULL when it cannot be measured.",
    )
    occurred_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the action completed (UTC)."
    )
    annotation_record_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Source annotation record of the event, if any."
    )
    review_revision_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Source review revision of the event, if any; no foreign key yet."
    )
    arbitration_vote_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Source arbitration vote of the event, if any; no foreign key yet."
    )
    exception_resolution_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Source exception resolution of the event, if any; no foreign key yet."
    )
