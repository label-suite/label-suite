"""add account deletion

Adds ``users.anonymized_code`` and creates ``user_deletion_request``
(data-table-dictionary §``users``, §``user_deletion_request``; account-deletion design
D8). ``anonymized_code`` is a nullable ``CHAR(6)`` with no default: the short code a
deleted account shows in place of its name, ``NULL`` while the account is not
anonymised. The unique index ``ix_users_anonymized_code`` allows any number of ``NULL``
values on both tiers and stops two transactions from assigning the same code. SQLite
gives ``CHAR(6)`` text affinity and checks no length; the application guarantees the
length and the alphabet. ``user_deletion_request`` holds one row per deleted account,
keyed by ``user_id``, with no foreign key to ``users`` and no other index: the record
must not depend on the account row it re-applies to.

``upgrade`` adds the column with ``op.add_column`` and builds the unique index with
``op.create_index``; both are native DDL on both tiers. It then creates the table.
``requested_at`` uses ``sa.DateTime(timezone=True)``, the DDL that the models'
``UtcDateTime`` renders, so this file does not depend on application code.

Raw DDL exception (backend-agent-rules B5, exception 1): ``downgrade`` drops the table,
then the index, then the column with ``op.drop_column`` outside ``batch_alter_table``, as
``31d64e7c8477`` does. SQLite then runs the native ``ALTER TABLE users DROP COLUMN
anonymized_code`` (3.35+), which needs the index gone first, and does not rebuild
``users``. A rebuild would copy and drop the table, which ``account_session``'s RESTRICT
refuses, whose CASCADE would delete password links, notification preferences, pending
Email changes and avatar reclaim candidates, and which would drop the Seeder protection
triggers.

Data loss on downgrade: every assigned ``anonymized_code`` and every deletion request
record is lost, and the anonymisation already done to deleted accounts is not undone.
A production database where any account has been deleted must not be downgraded past
this revision.

Revision ID: 504d4e0682a9
Revises: ca7b3831f63d
Create Date: 2026-12-07 00:18:40.652919
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "504d4e0682a9"
down_revision: str | Sequence[str] | None = "ca7b3831f63d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.add_column(
        "users",
        sa.Column(
            "anonymized_code",
            sa.CHAR(length=6),
            nullable=True,
            comment=(
                "Short code assigned when the account is deleted and shown in place of its "
                "name; NULL while the account is not anonymised."
            ),
        ),
    )
    op.create_index(op.f("ix_users_anonymized_code"), "users", ["anonymized_code"], unique=True)
    op.create_table(
        "user_deletion_request",
        sa.Column(
            "user_id",
            sa.Uuid(),
            nullable=False,
            comment="Identifier of the deleted account; deliberately not a foreign key.",
        ),
        sa.Column(
            "requested_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the account was deleted (UTC).",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_user_deletion_request")),
        comment="Accounts that were deleted; re-applied after restoring a backup.",
    )


def downgrade() -> None:
    """Revert the structure ``upgrade`` added: the table, the index, then the column."""
    op.drop_table("user_deletion_request")
    op.drop_index(op.f("ix_users_anonymized_code"), table_name="users")
    op.drop_column("users", "anonymized_code")
