"""create account avatar orphan scan cursor

Creates ``account_avatar_orphan_scan_cursor``, the single-row persisted position of the
daily profile-avatar orphan scan. ``scope`` is the primary key and may only be
``profile-avatar``. The owner and object key columns hold the last committed position
(an object or a listing boundary) and are either both null or both set. A cycle's
completion time cannot precede its start. The table has no foreign key: the position
is a filesystem scan location, not business ownership. No row is written.

Timestamp columns use ``sa.DateTime(timezone=True)``, the DDL that the models'
``UtcDateTime`` renders, so this file does not depend on application code.

Data loss on downgrade: only the scan position is lost; reclaim candidates and private
objects are untouched, and the next scan after upgrading again starts a new cycle.
Stop the worker before downgrading.

Revision ID: 01a3ae43a139
Revises: 6ce3b91e00c7
Create Date: 2026-12-03 21:01:21.336365
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "01a3ae43a139"
down_revision: str | Sequence[str] | None = "6ce3b91e00c7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "account_avatar_orphan_scan_cursor",
        sa.Column(
            "scope",
            sa.String(length=64),
            nullable=False,
            comment="Upload namespace the scan walks; always profile-avatar.",
        ),
        sa.Column(
            "owner_key",
            sa.String(length=64),
            nullable=True,
            comment=(
                "Owner segment of the last committed scan position; null when the cycle"
                " has just started or has completed."
            ),
        ),
        sa.Column(
            "object_key",
            sa.CHAR(length=65),
            nullable=True,
            comment=(
                "Object key or listing boundary of the last committed scan position;"
                " never a filesystem path."
            ),
        ),
        sa.Column(
            "cycle_started_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the current or most recent scan cycle started (UTC).",
        ),
        sa.Column(
            "last_completed_at",
            sa.DateTime(timezone=True),
            nullable=True,
            comment="When the most recent cycle reached the end (UTC); null while one runs.",
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the scan position was last committed (UTC).",
        ),
        sa.CheckConstraint(
            "scope = 'profile-avatar'",
            name=op.f("ck_account_avatar_orphan_scan_cursor_scope_profile_avatar"),
        ),
        sa.CheckConstraint(
            "(owner_key IS NULL AND object_key IS NULL)"
            " OR (owner_key IS NOT NULL AND object_key IS NOT NULL)",
            name=op.f("ck_account_avatar_orphan_scan_cursor_position_pair"),
        ),
        sa.CheckConstraint(
            "last_completed_at IS NULL OR last_completed_at >= cycle_started_at",
            name=op.f("ck_account_avatar_orphan_scan_cursor_completed_after_started"),
        ),
        sa.PrimaryKeyConstraint("scope", name=op.f("pk_account_avatar_orphan_scan_cursor")),
        comment="Persisted keyset position of the daily profile-avatar orphan scan.",
    )


def downgrade() -> None:
    """Revert everything ``upgrade`` did: drop the cursor table only."""
    op.drop_table("account_avatar_orphan_scan_cursor")
