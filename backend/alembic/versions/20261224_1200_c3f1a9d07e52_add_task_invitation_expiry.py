"""add task invitation expiry

An invitation is valid for 7 days from the last time it was sent, can be sent again, and an old
link has to be told apart from one that was never known (data-table-dictionary §五;
invitation-expiry system-design §資料模型異動). Two things are added and nothing else:

- ``task_member_invitation.resent_at``, nullable: when the invitation was last sent again.
- ``task_member_invitation_trace``: one row per link that was used, replaced or taken back, or
  that never took effect. It holds the hash of the code, the task, the role and what became of
  the link; no Email, no account and no time.

No existing row changes: ``resent_at`` stays empty, so an invitation sent before this revision is
valid from the time it was sent, and an older one shows as expired at once.

Both tiers use the native ``ADD COLUMN`` and ``DROP COLUMN`` (SQLite 3.35 and later), so no table
is rebuilt. Raw DML (backend-agent-rules B5, exception 3): the one ``DELETE`` matches no row and
only makes the SQLite driver open the transaction, as ``b4e8d1c60a27`` does, so that a failure
undoes the DDL too. It changes nothing and can be repeated.

Data loss: none on upgrade. Downgrade loses the times of sending again and every trace. The older
code knows no deadline, so the invitations still there become valid without end; after another
upgrade one that was sent again counts from the first time it was sent.

Revision ID: c3f1a9d07e52
Revises: b4e8d1c60a27
Create Date: 2026-12-24 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3f1a9d07e52"
down_revision: str | Sequence[str] | None = "b4e8d1c60a27"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TRACE_ROLE_CHECK = "task_role IN ('reviewer', 'annotator')"
"""Condition of ``ck_task_member_invitation_trace_task_role_allowed``."""

TRACE_OUTCOME_CHECK = (
    "outcome IN ('accepted', 'resent', 'removed', 'added_by_search', 'not_recorded')"
)
"""Condition of ``ck_task_member_invitation_trace_outcome_allowed``."""

OPEN_TRANSACTION = "DELETE FROM task_member_invitation WHERE 1 = 0"


def upgrade() -> None:
    """Add the time of sending again and the empty trace table."""
    op.execute(OPEN_TRANSACTION)
    op.add_column(
        "task_member_invitation",
        sa.Column(
            "resent_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the invitation was last sent again (UTC); NULL when it never was.",
        ),
    )
    op.create_table(
        "task_member_invitation_trace",
        sa.Column(
            "token_hash",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the link token; the raw token is never stored.",
        ),
        sa.Column("task_id", sa.Uuid(), nullable=False, comment="Task the link was for."),
        sa.Column(
            "task_role",
            sa.String(length=24),
            nullable=False,
            comment="Task role the link offered: reviewer or annotator.",
        ),
        sa.Column(
            "outcome",
            sa.String(length=24),
            nullable=False,
            comment=(
                "What became of the link: accepted, resent, removed, added_by_search or "
                "not_recorded; for looking up in the database only."
            ),
        ),
        sa.CheckConstraint(
            TRACE_ROLE_CHECK, name=op.f("ck_task_member_invitation_trace_task_role_allowed")
        ),
        sa.CheckConstraint(
            TRACE_OUTCOME_CHECK, name=op.f("ck_task_member_invitation_trace_outcome_allowed")
        ),
        sa.ForeignKeyConstraint(
            ["task_id"],
            ["task.id"],
            name=op.f("fk_task_member_invitation_trace_task_id_task"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("token_hash", name=op.f("pk_task_member_invitation_trace")),
        comment="Links of task invitations that no longer work; no Email, account or time.",
    )


def downgrade() -> None:
    """Drop the traces and the time of sending again; nothing else is touched."""
    op.execute(OPEN_TRANSACTION)
    op.drop_table("task_member_invitation_trace")
    op.drop_column("task_member_invitation", "resent_at")
