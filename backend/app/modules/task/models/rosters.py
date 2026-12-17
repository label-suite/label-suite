"""ORM model of the reviewer and arbitrator roster (``task_reviewer_roster_member``)."""

import uuid

from sqlalchemy import Boolean, ForeignKey, ForeignKeyConstraint, Integer, Uuid, false
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base

__all__ = ["TaskReviewerRosterMember"]


class TaskReviewerRosterMember(Base):
    """One reviewer membership on a task's review roster (``task_reviewer_roster_member``).

    The arbitrator roster is the rows with ``can_arbitrate`` set, so it is a subset of the
    reviewer roster by construction. ``(task_id, reviewer_membership_id)`` is a composite
    foreign key to ``task_membership(task_id, id)``, so a membership of another task cannot
    be put on this task's roster. A row counts only while its membership is active: a
    disabled reviewer's row is kept and counts again when the reviewer is enabled, and a
    removed reviewer's row is deleted in the same transaction. That the roster holds at
    least one reviewer, and one besides the arbitrators, is checked by the application.
    """

    __tablename__ = "task_reviewer_roster_member"
    __table_args__ = (
        ForeignKeyConstraint(
            ["task_id", "reviewer_membership_id"],
            ["task_membership.task_id", "task_membership.id"],
            ondelete="RESTRICT",
        ),
        {"comment": "Reviewer roster of a task; arbitrators are the rows that can arbitrate."},
    )

    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task.id", ondelete="RESTRICT"),
        primary_key=True,
        comment="Task the roster belongs to.",
    )
    reviewer_membership_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        primary_key=True,
        comment="Reviewer membership on the roster; with task_id, a membership of this task.",
    )
    can_arbitrate: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default=false(),
        comment="Whether the reviewer is also on the arbitrator roster.",
    )
    sort_order: Mapped[int] = mapped_column(
        Integer, comment="Display order of the reviewer on the roster."
    )
