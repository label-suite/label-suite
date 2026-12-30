"""ORM model of the reviews that were sent (``annotation_review_submission_revision``)."""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    ForeignKey,
    Integer,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime

__all__ = ["AnnotationReviewRevision"]


class AnnotationReviewRevision(Base):
    """The whole content of one sent review; the only authority on what was decided.

    Rows are only appended: triggers on both tiers refuse to change or delete one, because an
    arbitration refers to the review it saw. Another one refuses a new review of a unit that was
    ruled on. A migration that rebuilds this table on SQLite must
    create the triggers again.
    """

    __tablename__ = "annotation_review_submission_revision"
    __table_args__ = (
        UniqueConstraint(
            "assignment_id",
            "version",
            name="uq_annotation_review_submission_revision_unit_version",
        ),
        CheckConstraint("version >= 1", name="version_positive"),
        CheckConstraint("answer_version >= 1", name="answer_version_valid"),
        {"comment": "Append-only snapshots of every review sent, one per unit and version."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Review revision identifier."
    )
    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "annotation_review_unit.assignment_id",
            name="fk_annotation_review_submission_revision_unit",
            ondelete="RESTRICT",
        ),
        comment="Review unit that was reviewed.",
    )
    version: Mapped[int] = mapped_column(
        Integer, comment="Which review of the unit this is; starts at 1."
    )
    answer_version: Mapped[int] = mapped_column(
        Integer, comment="Version of the annotation record that was reviewed."
    )
    decision_payload: Mapped[dict[str, Any]] = mapped_column(
        JSON(none_as_null=True),
        comment="Decisions, corrections and reasons of every output, as sent.",
    )
    dispute_count: Mapped[int] = mapped_column(
        Integer,
        server_default=text("0"),
        comment="How many items this review left in dispute; 0 when it settled the unit.",
    )
    submitted_at: Mapped[datetime] = mapped_column(
        UtcDateTime, comment="When this review was sent (UTC)."
    )
