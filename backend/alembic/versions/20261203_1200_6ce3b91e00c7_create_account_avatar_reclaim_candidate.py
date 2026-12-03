"""create account avatar reclaim candidate

Creates ``account_avatar_reclaim_candidate`` for private profile-avatar objects whose
business reference was removed by a committed profile transaction. The account and
opaque object key form the primary key. The account foreign key cascades because a
candidate has no meaning without its owner. ``eligible_at`` is indexed for stable daily
batch reads and cannot precede ``detached_at``. No row is written.

Timestamp columns use ``sa.DateTime(timezone=True)``, the DDL that the models'
``UtcDateTime`` renders, so this file does not depend on application code.

Data loss on downgrade: pending candidates are lost, but this does not imply that their
private objects were deleted. Stop the new API and worker before downgrading.

Revision ID: 6ce3b91e00c7
Revises: 4b4000eee523
Create Date: 2026-12-03 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "6ce3b91e00c7"
down_revision: str | Sequence[str] | None = "4b4000eee523"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "account_avatar_reclaim_candidate",
        sa.Column(
            "user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that owns the detached private avatar object.",
        ),
        sa.Column(
            "object_key",
            sa.CHAR(length=65),
            nullable=False,
            comment="Opaque profile-avatar object key; never a filesystem path.",
        ),
        sa.Column(
            "detached_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the committed profile transaction detached the object (UTC).",
        ),
        sa.Column(
            "eligible_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="Earliest time the daily worker may reclaim the object (UTC).",
        ),
        sa.CheckConstraint(
            "eligible_at >= detached_at",
            name=op.f("ck_account_avatar_reclaim_candidate_eligible_after_detached"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_account_avatar_reclaim_candidate_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "user_id",
            "object_key",
            name=op.f("pk_account_avatar_reclaim_candidate"),
        ),
        comment="Detached private avatar objects awaiting daily reclamation.",
    )
    op.create_index(
        op.f("ix_account_avatar_reclaim_candidate_eligible_at"),
        "account_avatar_reclaim_candidate",
        ["eligible_at"],
        unique=False,
    )


def downgrade() -> None:
    """Revert everything ``upgrade`` did: drop the table and its index."""
    op.drop_table("account_avatar_reclaim_candidate")
