"""ORM model of a task membership (``task_membership``) and its member statuses."""

import uuid
from datetime import datetime
from typing import Literal

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Uuid, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.core.permissions import TASK_ROLES

__all__ = ["MEMBERSHIP_STATUSES", "MembershipStatus", "TaskMembership"]

MembershipStatus = Literal["invited", "active", "disabled", "removed"]
"""A member status: invited, active, disabled, or removed (kept, never shown)."""

MEMBERSHIP_STATUSES: tuple[MembershipStatus, ...] = ("invited", "active", "disabled", "removed")
"""Allowed values of ``task_membership.membership_status``.

``ck_task_membership_membership_status_allowed`` is built from this tuple, and its text must
stay equal to the migration's (``tests/unit/test_check_constraints_match_migrations.py``).
"""

_NOT_REMOVED = "membership_status <> 'removed'"


def _sql_list(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{value}'" for value in values)


class TaskMembership(Base):
    """One task role an account holds in one task (``task_membership``).

    An account may hold several task roles in a task, one row each. Removing a member keeps
    the row and marks it ``removed``, because records that name the membership must stay
    linked; joining again with the same role is a new row. The partial unique index
    ``ix_task_membership_task_user_role_not_removed`` therefore counts only rows that are
    not removed. Only an ``active`` row of a task that is not archived is effective.
    ``(task_id, id)`` is unique so tables such as the review roster can point at a
    membership of their own task through a composite foreign key.
    """

    __tablename__ = "task_membership"
    __table_args__ = (
        # Built from app.core's TASK_ROLES and MEMBERSHIP_STATUSES; the texts must stay
        # equal to the migration's literals, so a change needs a new migration.
        CheckConstraint(f"task_role IN ({_sql_list(TASK_ROLES)})", name="task_role_allowed"),
        CheckConstraint(
            f"membership_status IN ({_sql_list(MEMBERSHIP_STATUSES)})",
            name="membership_status_allowed",
        ),
        Index("ix_task_membership_user_status", "user_id", "membership_status"),
        # Parent key of composite foreign keys that must name a membership of the same task.
        Index("uq_task_membership_task_id_id", "task_id", "id", unique=True),
        Index(
            "ix_task_membership_task_user_role_not_removed",
            "task_id",
            "user_id",
            "task_role",
            unique=True,
            postgresql_where=text(_NOT_REMOVED),
            sqlite_where=text(_NOT_REMOVED),
        ),
        {"comment": "Task roles held by accounts; one row per task, account and role."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Membership identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task.id", ondelete="RESTRICT"),
        comment="Task the role is held in.",
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that holds the role.",
    )
    task_role: Mapped[str] = mapped_column(
        String(24), comment="Task role; decided on joining and read-only afterwards."
    )
    membership_status: Mapped[str] = mapped_column(
        String(16),
        comment="Member status: invited, active, disabled, or removed (row kept on removal).",
    )
    last_activity_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime, comment="When the member last worked in the task (UTC); NULL before."
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the account joined with this role (UTC)."
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        default=utc_now,
        onupdate=utc_now,
        comment="When the member status last changed (UTC).",
    )
