"""ORM model of what the project leader resolved (``annotation_exception_resolution``).

It is not exported by the package: it holds an answer the leader wrote and his reasons, and is read
through one repository.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CHAR,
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
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime
from app.modules.task.work_states import EXCEPTION_ACTIONS

__all__ = ["AnnotationExceptionResolution"]


class AnnotationExceptionResolution(Base):
    """How the project leader resolved one disputed item; a confirmation writes one row for each.

    One confirmation is one ``batch_no`` within the unit, taken under the unit's lock. What holds
    for an item is the row of its vote with the greatest one; without any the item is as it was
    ruled. An answer of the leader's own takes the place of every item of its output type, decided
    ones too, so it writes a row for each and the answer itself only into the row of the item he
    opened. The choice is stored and not the value, which follows from the vote.

    ``request_digest`` only finds the same confirmation again when it is sent twice; it belongs in
    no answer, log or error. Nothing in the database compares ``task_id``, ``run_id`` and the vote
    with the unit, so whoever writes a row takes them from it.

    Rows are only appended: triggers on both tiers refuse to change or delete one. A migration that
    rebuilds this table on SQLite must create the triggers again.
    """

    __tablename__ = "annotation_exception_resolution"
    __table_args__ = (
        UniqueConstraint(
            "assignment_id",
            "batch_no",
            "vote_id",
            name="uq_annotation_exception_resolution_unit_batch_vote",
        ),
        ForeignKeyConstraint(
            ["task_id", "resolved_by_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_exception_resolution_resolved_by_membership",
            ondelete="RESTRICT",
        ),
        # Tells which items of a run are still open.
        Index("ix_annotation_exception_resolution_run_vote", "run_id", "vote_id"),
        CheckConstraint("batch_no >= 1", name="batch_no_positive"),
        CheckConstraint(
            "action IN ({})".format(", ".join(f"'{action}'" for action in EXCEPTION_ACTIONS)),
            name="action_allowed",
        ),
        CheckConstraint("custom_answer IS NULL OR action = 'custom'", name="custom_answer_only"),
        {"comment": "Append-only resolutions of items no arbiter took a side of."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Resolution identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(Uuid, comment="Task of the unit.")
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid, comment="Run of the unit.")
    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "annotation_review_unit.assignment_id",
            name="fk_annotation_exception_resolution_unit",
            ondelete="RESTRICT",
        ),
        comment="Review unit the item is of.",
    )
    vote_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "annotation_arbitration_vote.id",
            name="fk_annotation_exception_resolution_vote",
            ondelete="RESTRICT",
        ),
        comment="The ruling on the item; its output type and key are those of the item.",
    )
    batch_no: Mapped[int] = mapped_column(
        Integer, comment="Which confirmation of the unit this is; starts at 1, the greatest holds."
    )
    action: Mapped[str] = mapped_column(
        String(16), comment="What was decided: annotator, reviewer, custom or exclude."
    )
    reason: Mapped[str] = mapped_column(
        Text, comment="Reason given for it; empty when none, always written."
    )
    custom_answer: Mapped[dict[str, Any] | None] = mapped_column(
        JSON(none_as_null=True),
        comment="Answer the leader wrote; only for custom, in the row of the item he opened.",
    )
    request_digest: Mapped[str] = mapped_column(
        CHAR(64), comment="SHA-256 of the request without its times; finds one that is sent again."
    )
    resolved_by_membership_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Membership that confirmed; a membership of the same task."
    )
    resolved_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When it was confirmed (UTC)."
    )
