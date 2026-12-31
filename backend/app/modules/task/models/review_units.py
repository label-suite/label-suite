"""ORM model of a review unit and who reviews it (``annotation_review_unit``)."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKeyConstraint, Index, Integer, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, UtcDateTime

__all__ = ["AnnotationReviewUnit"]


class AnnotationReviewUnit(Base):
    """One annotator's submitted work on one item: whose review it is and how far that is.

    The item is the slot's, kept here as well so that a reviewer's items can be counted without
    looking every slot up. Only ``ReviewHandOutRepository.add`` writes it, from the slot itself.

    The row is added with the slot's first submission, so a unit exists exactly when there is a row;
    its key is the slot, so a unit has one reviewer at most. Without a reviewer it waits for
    somebody who can take it. A unit that was reviewed keeps its reviewer. Its state is never
    stored: no review sent yet is pending, one sent and not settled is disputed, and ``settled_at``
    makes it finalized. ``settled_at`` is written once, by the action that settles the unit and in
    the same transaction. ``ruled_at`` and ``ruled_by_membership_id`` are written once too, together
    with the rows of the ruling; from then on a trigger refuses every further review of the unit.
    Other tables point here with RESTRICT, so SQLite cannot rebuild this one: a migration edits its
    stored definition instead. Whom a unit belongs to is never told to an annotator.

    PostgreSQL counts the table again after a hundredth of it has changed (revision
    ``b7d2c9e4f135``); that setting is not declared here, because Alembic does not compare it.
    """

    __tablename__ = "annotation_review_unit"
    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "run_id", "assignment_id"],
            [
                "task_annotation_assignment.task_id",
                "task_annotation_assignment.task_run_id",
                "task_annotation_assignment.id",
            ],
            name="fk_annotation_review_unit_assignment",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "reviewer_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_review_unit_reviewer_membership",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "ruled_by_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_annotation_review_unit_ruled_by_membership",
            ondelete="RESTRICT",
        ),
        Index(
            "ix_annotation_review_unit_run_reviewer_version_item",
            "run_id",
            "reviewer_membership_id",
            "review_version",
            "dataset_item_id",
        ),
        # The units somebody ruled on; few are, and every reviewer's list asks for them.
        Index(
            "ix_annotation_review_unit_run_ruled_by",
            "run_id",
            "ruled_by_membership_id",
            postgresql_where=text("ruled_by_membership_id IS NOT NULL"),
            sqlite_where=text("ruled_by_membership_id IS NOT NULL"),
        ),
        CheckConstraint("review_version >= 0", name="review_version_nonnegative"),
        CheckConstraint(
            "review_version = 0 OR reviewer_membership_id IS NOT NULL", name="reviewed_has_reviewer"
        ),
        CheckConstraint("(review_version = 0) = (reviewed_at IS NULL)", name="reviewed_has_time"),
        CheckConstraint("settled_at IS NULL OR review_version > 0", name="settled_was_reviewed"),
        CheckConstraint(
            "(ruled_at IS NULL) = (ruled_by_membership_id IS NULL)", name="ruled_together"
        ),
        CheckConstraint("ruled_at IS NULL OR review_version > 0", name="ruled_was_reviewed"),
        {"comment": "Review units: one per submitted slot, with its reviewer and how far it is."},
    )

    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, comment="Annotation slot under review; one unit per slot."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task of the slot; first part of the review unit key."
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Run of the slot; second part of the review unit key."
    )
    dataset_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Item of the slot, copied from it when the unit is added; never changes."
    )
    reviewer_membership_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Reviewer membership the unit belongs to; NULL when nobody took it yet."
    )
    review_version: Mapped[int] = mapped_column(
        Integer, default=0, comment="How often a review was sent; 0 means pending."
    )
    reviewed_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the last review was sent (UTC); NULL before the first."
    )
    settled_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the unit was finalized (UTC); written once, NULL until then."
    )
    ruled_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the unit was ruled on (UTC); written once, NULL until then."
    )
    ruled_by_membership_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, comment="Membership that ruled on the unit; NULL until then."
    )
