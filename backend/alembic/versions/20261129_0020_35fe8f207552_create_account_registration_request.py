"""create account registration request

Creates ``account_registration_request`` (data-table-dictionary
§``account_registration_request``, self-register design D11): one row per
self-registration submission until its link is used. The table has no foreign key
and nothing refers to it. ``downgrade`` drops the table with its indexes and leaves
every other table and its rows alone. No row is written.

The partial unique index on ``email`` keeps at most one open request per Email; it is
written the same way as ``users.is_seeder`` (``postgresql_where`` / ``sqlite_where``),
so both tiers carry the same predicate and the same name.

Timestamp columns use ``sa.DateTime(timezone=True)``, the DDL that the models'
``UtcDateTime`` renders, so this file does not depend on application code.

Revision ID: 35fe8f207552
Revises: 4180e5b4471c
Create Date: 2026-11-29 00:20:22.009123
"""

from collections.abc import Sequence
from datetime import datetime

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "35fe8f207552"
down_revision: str | Sequence[str] | None = "4180e5b4471c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OPEN_REQUEST = "used_at IS NULL AND invalidated_at IS NULL"


def _utc(nullable: bool, comment: str, name: str) -> sa.Column[datetime]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable, comment=comment)


def upgrade() -> None:
    """Apply this revision."""
    op.create_table(
        "account_registration_request",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Registration request identifier."),
        sa.Column(
            "email",
            sa.String(length=254),
            nullable=False,
            comment="Submitted mail address, stored already normalised (NFKC + casefold).",
        ),
        sa.Column(
            "name",
            sa.String(length=100),
            nullable=False,
            comment="Submitted display name, 1 to 100 characters after trimming.",
        ),
        sa.Column(
            "hashed_password",
            sa.String(),
            nullable=False,
            comment="Hash of the submitted password; the raw password is never stored.",
        ),
        sa.Column(
            "token_hash",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the link token; the raw token is never stored.",
        ),
        _utc(False, "When the link expires (UTC); expired rows are purged.", "expires_at"),
        _utc(
            True,
            "When the link was used and the account created (UTC); NULL if unused.",
            "used_at",
        ),
        _utc(
            True,
            "When the link was invalidated (UTC); NULL if not invalidated.",
            "invalidated_at",
        ),
        _utc(
            False,
            "When the request was submitted (UTC); submissions are counted by this.",
            "created_at",
        ),
        sa.CheckConstraint(
            "length(name) BETWEEN 1 AND 100",
            name=op.f("ck_account_registration_request_name_length"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_account_registration_request")),
        sa.UniqueConstraint("token_hash", name=op.f("uq_account_registration_request_token_hash")),
        comment="Pending self-registration requests; readable by no user, purged on expiry.",
    )
    op.create_index(
        "ix_account_registration_request_email_created_at",
        "account_registration_request",
        ["email", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_account_registration_request_email_open",
        "account_registration_request",
        ["email"],
        unique=True,
        postgresql_where=sa.text(OPEN_REQUEST),
        sqlite_where=sa.text(OPEN_REQUEST),
    )
    op.create_index(
        op.f("ix_account_registration_request_expires_at"),
        "account_registration_request",
        ["expires_at"],
        unique=False,
    )


def downgrade() -> None:
    """Revert everything ``upgrade`` did: drop the table together with its indexes."""
    op.drop_table("account_registration_request")
