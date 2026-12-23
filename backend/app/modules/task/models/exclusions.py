"""ORM model of the irrevocable exclusion of an annotation slot (``task_annotation_exclusion``)."""

import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["TaskAnnotationExclusion"]


class TaskAnnotationExclusion(Base):
    """The evidence that a project owner excluded one annotation slot; at most one per slot.

    The table is separate from the slot so that an empty ``assignee_membership_id`` (waiting
    to be reassigned) can never be read as excluded. A row never changes and is never
    deleted; the database cannot refuse a DELETE, so the application offers no path to one.
    Both foreign keys restrict deletion. The slot's task, run, item and number are not
    stored here: they are immutable on the slot and follow from ``assignment_id``. The
    reason is required and cannot be empty; a blank-only reason is refused by the
    application. No endpoint an annotator can reach may return a row, because it holds the
    excluder and the reason.
    """

    __tablename__ = "task_annotation_exclusion"
    __table_args__ = (
        UniqueConstraint("assignment_id", name="uq_task_annotation_exclusion_assignment_id"),
        CheckConstraint("reason <> ''", name="reason_not_empty"),
        {"comment": "Irrevocable exclusions of annotation slots; at most one row per slot."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Exclusion record identifier."
    )
    assignment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "task_annotation_assignment.id",
            name="fk_task_annotation_exclusion_assignment",
            ondelete="RESTRICT",
        ),
        comment="Annotation slot that was excluded; at most one exclusion per slot.",
    )
    excluded_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that excluded the slot.",
    )
    excluded_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the slot was excluded (UTC)."
    )
    reason: Mapped[str] = mapped_column(
        String, comment="Why the slot was excluded; required and not empty."
    )
