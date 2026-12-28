"""ORM models of a task member invitation and of its links that no longer work."""

import uuid
from datetime import datetime
from typing import Literal, get_args

from sqlalchemy import CHAR, CheckConstraint, ForeignKey, String, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.core.clock import utc_now
from app.core.db import Base, UtcDateTime
from app.core.permissions import TASK_ROLES, TaskRole

__all__ = [
    "ASSIGNABLE_TASK_ROLES",
    "InvitationOutcome",
    "TaskMemberInvitation",
    "TaskMemberInvitationTrace",
]

ASSIGNABLE_TASK_ROLES: tuple[TaskRole, ...] = tuple(
    role for role in TASK_ROLES if role != "project_leader"
)
"""Task roles a project leader can give by adding or inviting a member.

``ck_task_member_invitation_task_role_allowed`` and its twin on the trace table are built from
this tuple, and their text must stay equal to the migrations'
(``tests/unit/test_check_constraints_match_migrations.py``).
"""

InvitationOutcome = Literal["accepted", "resent", "removed", "added_by_search", "not_recorded"]
"""What became of a link: used, replaced by a newer mail, taken back with the invitation,
settled by adding the person by search, or sent without ever taking effect."""


def _allowed(name: str, values: tuple[str, ...]) -> str:
    """Return the CHECK text that keeps the column ``name`` to ``values``."""
    return f"{name} IN (" + ", ".join(f"'{value}'" for value in values) + ")"


class TaskMemberInvitation(Base):
    """An email invitation to join a task that has not been accepted yet.

    The invitee may have no account, and ``task_membership.user_id`` is required, so an
    invitation is not a membership: accepting it adds an active membership and deletes this
    row, and removing it deletes the row. Sending it again replaces ``token_hash`` and
    ``resent_at`` together; nothing else is ever updated. It is valid for 7 days from the last
    time it was sent (``invitation_validity``); an expired row stays. Only the hash of the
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
        CheckConstraint(_allowed("task_role", ASSIGNABLE_TASK_ROLES), name="task_role_allowed"),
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
    resent_at: Mapped[datetime | None] = mapped_column(
        UtcDateTime,
        comment="When the invitation was last sent again (UTC); NULL when it never was.",
    )


class TaskMemberInvitationTrace(Base):
    """One link of a task invitation that no longer works, or that never took effect.

    It lets an old link be answered rightly: whoever already holds the role in the task is told
    nothing, everyone else that the link is no longer valid. A row is added in the transaction
    that ends the link and never changes; it is looked up by its key only and is not cleaned
    up. ``outcome`` is for looking up in the database: no code decides by it and no response
    carries it. There is no Email, account or time in it.
    """

    __tablename__ = "task_member_invitation_trace"
    __table_args__ = (
        # Both texts must stay equal to the migration's literals.
        CheckConstraint(_allowed("task_role", ASSIGNABLE_TASK_ROLES), name="task_role_allowed"),
        CheckConstraint(_allowed("outcome", get_args(InvitationOutcome)), name="outcome_allowed"),
        {"comment": "Links of task invitations that no longer work; no Email, account or time."},
    )

    token_hash: Mapped[str] = mapped_column(
        CHAR(64),
        primary_key=True,
        comment="Hex SHA-256 of the link token; the raw token is never stored.",
    )
    task_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("task.id", ondelete="RESTRICT"), comment="Task the link was for."
    )
    task_role: Mapped[str] = mapped_column(
        String(24), comment="Task role the link offered: reviewer or annotator."
    )
    outcome: Mapped[InvitationOutcome] = mapped_column(
        String(24),
        comment=(
            "What became of the link: accepted, resent, removed, added_by_search or "
            "not_recorded; for looking up in the database only."
        ),
    )
