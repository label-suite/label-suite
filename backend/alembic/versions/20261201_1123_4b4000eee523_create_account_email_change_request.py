"""create account email change request

Creates ``account_email_change_request`` (data-table-dictionary
§``account_email_change_request``): the one pending Email change of an account, kept
between submitting the new Email and clicking the verification link. ``user_id`` is both
primary key and foreign key to ``users.id`` (``ON DELETE CASCADE``), so an account has at
most one row. ``pending_email`` has no unique constraint: another account's pending
change to the same Email does not count as "in use"; the check happens against
``users.email`` when the link is clicked. ``token_hash`` is unique and stores only the
hash. ``expires_at`` is indexed for the daily purge. No row is written.

``users`` is not touched. ``downgrade`` only drops the new table, so SQLite never
rebuilds ``users`` (its ``account_session`` RESTRICT would refuse, and the cascade would
delete dependent rows).

Timestamp columns use ``sa.DateTime(timezone=True)``, the DDL that the models'
``UtcDateTime`` renders, so this file does not depend on application code.

Data loss on downgrade: every pending Email change is lost; the owners submit again.

Revision ID: 4b4000eee523
Revises: 31d64e7c8477
Create Date: 2026-12-01 11:23:41.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "4b4000eee523"
down_revision: str | Sequence[str] | None = "31d64e7c8477"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "account_email_change_request",
        sa.Column(
            "user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that asked for the change; at most one pending change per account.",
        ),
        sa.Column(
            "pending_email",
            sa.String(length=254),
            nullable=False,
            comment="Pending new mail address, already normalised (NFKC + casefold); not unique.",
        ),
        sa.Column(
            "token_hash",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the link token; the raw token is never stored.",
        ),
        sa.Column(
            "expires_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the link expires (UTC); expired rows are purged daily.",
        ),
        sa.Column(
            "last_sent_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the verification mail was last sent (UTC); resends are paced by this.",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_account_email_change_request_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_account_email_change_request")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_account_email_change_request_token_hash")),
        comment="Pending Email change of an account, one row per account; purged on expiry.",
    )
    op.create_index(
        op.f("ix_account_email_change_request_expires_at"),
        "account_email_change_request",
        ["expires_at"],
        unique=False,
    )


def downgrade() -> None:
    """Revert everything ``upgrade`` did: drop the table together with its index."""
    op.drop_table("account_email_change_request")
