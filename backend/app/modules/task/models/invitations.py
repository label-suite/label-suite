"""ORM model of a pending task member invitation (``task_member_invitation``)."""

import uuid
from datetime import datetime

from sqlalchemy import CHAR, CheckConstraint, ForeignKey, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.core.permissions import TASK_ROLES, TaskRole

__all__ = ["ASSIGNABLE_TASK_ROLES", "TaskMemberInvitation"]

ASSIGNABLE_TASK_ROLES: tuple[TaskRole, ...] = tuple(
    role for role in TASK_ROLES if role != "project_leader"
)
"""Task roles a project leader can give by adding or inviting a member.

``ck_task_member_invitation_task_role_allowed`` is built from this tuple, and its text must
stay equal to the migration's (``tests/unit/test_check_constraints_match_migrations.py``).
"""


class TaskMemberInvitation(Base):
    """An email invitation to join a task that has not been accepted yet.

    The invitee may have no account, and ``task_membership.user_id`` is required, so an
    invitation is not a membership: accepting it adds an active membership and deletes this
    row, and removing it deletes the row. The row is never updated. Only the hash of the
    link token is kept, and no response carries it; the link grants nothing by itself,
    because accepting also needs the signed-in account's current email to equal ``email``.
    """

    __tablename__ = "task_member_invitation"
    __table_args__ = (
        UniqueConstraint(
            "task_id",
            "email",
            "task_role",
            name="uq_task_member_invitation_task_id_email_task_role",
        ),
        UniqueConstraint("token_hash", name="uq_task_member_invitation_token_hash"),
        # Built from ASSIGNABLE_TASK_ROLES; the text must stay equal to the migration's
        # literal, so a change needs a new migration.
        CheckConstraint(
            "task_role IN (" + ", ".join(f"'{role}'" for role in ASSIGNABLE_TASK_ROLES) + ")",
            name="task_role_allowed",
        ),
        {"comment": "Pending email invitations to join a task; deleted on accept or removal."},
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4, comment="Invitation identifier."
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("task.id", ondelete="RESTRICT"),
        comment="Task the invitation is for.",
    )
    email: Mapped[str] = mapped_column(
        String(254),
        comment="Invited email, normalised the same way as users.email.",
    )
    task_role: Mapped[str] = mapped_column(
        String(24), comment="Task role offered: reviewer or annotator."
    )
    token_hash: Mapped[str] = mapped_column(
        CHAR(64), comment="Hex SHA-256 of the link token; the raw token is never stored."
    )
    invited_by_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("users.id", ondelete="RESTRICT"),
        comment="Account that sent the invitation.",
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, default=utc_now, comment="When the invitation was sent (UTC)."
    )
