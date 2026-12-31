"""ORM models of a ruling on a unit in dispute and of the answer it ends with.

``annotation_arbitration_vote`` and ``annotation_final_answer``. Neither is exported by the package:
both hold what only the parties of a dispute may see, and are read through one repository.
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
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime
from app.modules.task.work_states import ARBITRATION_CHOICES, RULED_AS

__all__ = ["AnnotationArbitrationVote", "AnnotationFinalAnswer"]


class AnnotationArbitrationVote(Base):
    """What somebody ruled on one disputed item; a ruling writes one row for every item.

    The choice is stored and not the value: the answer, the review and the key never change, so the
    value follows from them. ``item_digest`` stands in the unique key for ``item_key``, which can be
    longer than an index row of PostgreSQL. ``item_key`` holds text of the answer and belongs in no
    log or error. Nothing in the database compares ``task_id`` and ``run_id`` with the unit's, so
    whoever writes a row copies them from it.

    Rows are only appended: triggers on both tiers refuse to change or delete one. A migration that
    rebuilds this table on SQLite must create the triggers again.
    """

    __tablename__ = "annotation_arbitration_vote"
    __table_args__ = (
        UniqueConstraint(
            "assignment_id",
            "output_key",
            "item_digest",
            name="uq_annotation_arbitration_vote_unit_output_digest",
        ),
        UniqueConstraint(
            "assignment_id", "item_no", name="uq_annotation_arbitration_vote_unit_item_no"
        ),
        ForeignKeyConstraint(
            ["task_id", "ruled_by_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_arbitration_vote_ruled_by_membership",
            ondelete="RESTRICT",
        ),
        # Counts the items of a run that were left to the project leader.
        Index("ix_annotation_arbitration_vote_run_choice", "run_id", "choice"),
        CheckConstraint("item_no >= 1", name="item_no_positive"),
        CheckConstraint(
            "choice IN ({})".format(", ".join(f"'{choice}'" for choice in ARBITRATION_CHOICES)),
            name="choice_allowed",
        ),
        {"comment": "Append-only rulings on disputed items, one per unit and item."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Ruling identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(Uuid, comment="Task of the unit.")
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid, comment="Run of the unit.")
    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "annotation_review_unit.assignment_id",
            name="fk_annotation_arbitration_vote_unit",
            ondelete="RESTRICT",
        ),
        comment="Review unit that was ruled on.",
    )
    review_revision_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "annotation_review_submission_revision.id",
            name="fk_annotation_arbitration_vote_review_revision",
            ondelete="RESTRICT",
        ),
        comment="The review the arbiter saw.",
    )
    item_no: Mapped[int] = mapped_column(
        Integer, comment="Place of the item among the disputed items of the unit; starts at 1."
    )
    output_key: Mapped[str] = mapped_column(String(120), comment="Output type of the item.")
    item_key: Mapped[str] = mapped_column(
        Text, comment="Derived key of the item within its output type; holds text of the answer."
    )
    item_digest: Mapped[str] = mapped_column(
        CHAR(64), comment="SHA-256 of item_key in hexadecimal; stands for it in the unique key."
    )
    choice: Mapped[str] = mapped_column(
        String(16), comment="Whose answer was taken: annotator, reviewer or neither."
    )
    reason: Mapped[str] = mapped_column(
        Text, comment="Reason given for the ruling; empty when none, always written."
    )
    ruled_by_membership_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Membership that ruled; a membership of the same task."
    )
    ruled_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the unit was ruled on (UTC); the same as the unit's."
    )
    ruled_as: Mapped[str] = mapped_column(
        String(32),
        # On the column, where a revision can add it to a table of SQLite without a rebuild.
        CheckConstraint(
            "ruled_as IN ({})".format(", ".join(f"'{ruled_as}'" for ruled_as in RULED_AS)),
            name="ruled_as_allowed",
        ),
        server_default=text("'arbiter'"),
        comment=(
            "As what somebody ruled: an arbiter, or a project leader for want of an arbiter who"
            " could."
        ),
    )


class AnnotationFinalAnswer(Base):
    """The answer of a unit that was settled by a ruling, worked out once and kept.

    Only such units have a row; the final answer of any other settled unit is that of its last
    review. A later change of the rules therefore never changes what was settled.

    Rows are only appended: triggers on both tiers refuse to change or delete one. A migration that
    rebuilds this table on SQLite must create the triggers again.
    """

    __tablename__ = "annotation_final_answer"
    __table_args__ = (
        {"comment": "Append-only final answers of the units that were settled by a ruling."},
    )

    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "annotation_review_unit.assignment_id",
            name="fk_annotation_final_answer_unit",
            ondelete="RESTRICT",
        ),
        primary_key=True,
        comment="Review unit the answer is of; one answer per unit.",
    )
    payload: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True),
        comment="Final answer of every output, what was left out with it and what it rests on.",
    )
    settled_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When the unit was settled (UTC); the same as the unit's."
    )
