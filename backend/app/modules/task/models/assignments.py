"""ORM model of a fixed annotation slot (``task_annotation_assignment``)."""

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    ForeignKeyConstraint,
    Index,
    Integer,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime

__all__ = ["TaskAnnotationAssignment"]


class TaskAnnotationAssignment(Base):
    """One annotation slot of an item in a run, and the annotator it is assigned to.

    The slot's id never changes, whether the assignee is disabled, the slot goes back to the
    unassigned pool or it is reassigned; only ``assignee_membership_id`` and ``updated_at``
    change. NULL means waiting to be reassigned, not excluded: exclusion is another table.
    There is no status column on purpose, because the work status is derived from the
    exclusion, the current record and the assignee, in that order. ``(task_id, task_run_id,
    id)`` is unique so records, history events and review rows can point at a slot of their
    own task and run.

    PostgreSQL counts the table again after a hundredth of it has changed (revision
    ``b7d2c9e4f135``); that setting is not declared here, because Alembic does not compare it.
    """

    __tablename__ = "task_annotation_assignment"
    __table_args__ = (
        UniqueConstraint(
            "task_id",
            "task_run_id",
            "id",
            name="uq_task_annotation_assignment_task_id_run_id_id",
        ),
        UniqueConstraint(
            "task_run_id",
            "dataset_item_id",
            "slot_no",
            name="uq_task_annotation_assignment_run_id_item_id_slot_no",
        ),
        Index(
            "ix_task_annotation_assignment_task_id_assignee",
            "task_id",
            "assignee_membership_id",
        ),
        ForeignKeyConstraint(
            ["task_id", "task_run_id"],
            ["task_run.task_id", "task_run.id"],
            name="fk_task_annotation_assignment_task_run",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_run_id", "dataset_item_id"],
            ["task_run_item.task_run_id", "task_run_item.dataset_item_id"],
            name="fk_task_annotation_assignment_task_run_item",
            ondelete="RESTRICT",
        ),
        ForeignKeyConstraint(
            ["task_id", "assignee_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            name="fk_task_annotation_assignment_assignee",
            ondelete="RESTRICT",
        ),
        CheckConstraint("slot_no >= 1", name="slot_no_positive"),
        {"comment": "Fixed annotation slots of run items and their current assignees."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Annotation slot identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Task the slot belongs to; scopes the composite foreign keys."
    )
    task_run_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Run the slot belongs to; a run of the same task."
    )
    dataset_item_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, comment="Public dataset item of the slot; an item of the same run."
    )
    slot_no: Mapped[int] = mapped_column(
        Integer, comment="Slot number within the item; starts at 1."
    )
    assignee_membership_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        comment="Membership currently assigned; NULL means waiting to be reassigned.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the slot was created (UTC)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        onupdate=utc_now,
        comment="When the assignee last changed (UTC).",
    )
