"""create account password tables

Creates ``account_password_token`` and ``account_password_reset_request``
(data-table-dictionary §``account_password_token``, §``account_password_reset_request``,
reset-password design D11). The first holds one-time reset and invitation links and
refers to ``users`` with ``ON DELETE CASCADE``; the second only counts accepted reset
requests per normalised Email and has no foreign key. ``downgrade`` drops both tables
with their indexes, in the reverse order, and leaves every other table and its rows
alone. No row is written.

The partial unique index on ``account_password_token.user_id`` keeps at most one open
link per account; it is written the same way as ``users.is_seeder``
(``postgresql_where`` / ``sqlite_where``), so both tiers carry the same predicate and
the same name.

The purpose values are written as literals so this file does not import the
application; they must match ``PASSWORD_LINK_PURPOSES`` in
``app.modules.account.schemas``. Timestamp columns use ``sa.DateTime(timezone=True)``,
the DDL that the models' ``UtcDateTime`` renders.

Revision ID: 93afc46933b9
Revises: 35fe8f207552
Create Date: 2026-11-29 04:26:31.260783
"""

from collections.abc import Sequence
from datetime import datetime

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "93afc46933b9"
down_revision: str | Sequence[str] | None = "35fe8f207552"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OPEN_LINK = "used_at IS NULL AND invalidated_at IS NULL"


def _utc(nullable: bool, comment: str, name: str) -> sa.Column[datetime]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable, comment=comment)


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "account_password_token",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Password link identifier."),
        sa.Column(
            "user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account whose password this link sets.",
        ),
        sa.Column(
            "purpose",
            sa.String(),
            nullable=False,
            comment="What the link is for: 'reset' or 'invite'; decides its lifetime.",
        ),
        sa.Column(
            "token_hash",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the link token; the raw token is never stored.",
        ),
        _utc(
            False,
            "When the link expires (UTC); 30 minutes for reset, 24 hours for invite.",
            "expires_at",
        ),
        _utc(True, "When the link was used to set a password (UTC); NULL if unused.", "used_at"),
        _utc(
            True,
            "When the link was invalidated (UTC); NULL if not invalidated.",
            "invalidated_at",
        ),
        _utc(False, "When the link was issued (UTC).", "created_at"),
        sa.CheckConstraint(
            "purpose IN ('reset', 'invite')",
            name=op.f("ck_account_password_token_purpose_allowed"),
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_account_password_token_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_account_password_token")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_account_password_token_token_hash")),
        comment="One-time password reset and invitation links; readable by no user.",
    )
    op.create_index(
        op.f("ix_account_password_token_user_id"),
        "account_password_token",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        "ix_account_password_token_user_id_open",
        "account_password_token",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text(OPEN_LINK),
        sqlite_where=sa.text(OPEN_LINK),
    )

    op.create_table(
        "account_password_reset_request",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Reset request identifier."),
        sa.Column(
            "email",
            sa.String(length=254),
            nullable=False,
            comment="Requested mail address, stored already normalised (NFKC + casefold).",
        ),
        _utc(
            False,
            "When the request was accepted (UTC); requests are counted by this.",
            "created_at",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_account_password_reset_request")),
        comment="Accepted password-reset requests, kept only to count them per hour.",
    )
    op.create_index(
        "ix_account_password_reset_request_email_created_at",
        "account_password_reset_request",
        ["email", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    """Revert everything ``upgrade`` did: drop both tables, with their indexes, in reverse."""
    op.drop_table("account_password_reset_request")
    op.drop_table("account_password_token")
