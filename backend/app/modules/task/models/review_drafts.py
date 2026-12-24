"""ORM model of a reviewer's private draft of decisions (``annotation_review_draft``)."""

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
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["AnnotationReviewDraft"]

_VALID = "invalidated_at IS NULL"


class AnnotationReviewDraft(Base):
    """What a reviewer decided on a unit and has not sent yet; theirs alone.

    Nobody else may read it or learn that there is one, so only ``repository/review_drafts.py``
    imports this model. It is a table of its own because a column next to the unit would show
    everybody who reads the unit. A draft ends with ``invalidated_at``: when the review is sent
    or the unit goes to somebody else; the row stays and nothing reads it. It points at the unit
    and not at the slot, so that saving it, which holds the unit, never waits for the slot's lock.
    """

    __tablename__ = "annotation_review_draft"
    __table_args__ = (
        Index(
            "ix_annotation_review_draft_unit_reviewer_valid",
            "assignment_id",
            "reviewer_membership_id",
            unique=True,
            postgresql_where=text(_VALID),
            sqlite_where=text(_VALID),
        ),
        ForeignKeyConstraint(
            ["task_id", "reviewer_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_review_draft_reviewer_membership",
            ondelete="RESTRICT",
        ),
        CheckConstraint("version >= 1", name="version_positive"),
        {"comment": "Decisions a reviewer has not sent; readable by that reviewer alone."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Review draft identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(Uuid, comment="Task of the unit.")
    run_id: Mapped[uuid.UUID] = mapped_column(Uuid, comment="Run of the unit.")
    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "annotation_review_unit.assignment_id",
            name="fk_annotation_review_draft_unit",
            ondelete="RESTRICT",
        ),
        comment="Review unit the draft is about.",
    )
    reviewer_membership_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="The only membership that may read or write the draft."
    )
    decision_payload: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True),
        comment="Unsent decisions per output, each with a fingerprint of the answer it saw.",
    )
    version: Mapped[int] = mapped_column(
        Integer, comment="Optimistic lock version of the draft; starts at 1."
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the draft was last saved (UTC)."
    )
    invalidated_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the draft ended (UTC); NULL while it can be restored."
    )
