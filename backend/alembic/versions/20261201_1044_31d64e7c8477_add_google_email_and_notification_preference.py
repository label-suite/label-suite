"""add google email and notification preference

Adds ``users.google_email`` and creates ``account_notification_preference``
(data-table-dictionary §``users``, §``account_notification_preference``;
profile-settings design P-D3). ``google_email`` is a nullable display snapshot of the
Email Google reports for the linked account; it has no index and no unique constraint.
The new table holds one row per account and event key, with a composite primary key and
``ON DELETE CASCADE`` to ``users``. ``event_key`` has no CHECK: the valid keys live in
the application's event registry, so a new event needs no migration. No row is written;
a missing row means both channels are on.

Raw DDL exception (backend-agent-rules B5, exception 1): ``downgrade`` drops the column
with ``op.drop_column`` outside ``batch_alter_table``. SQLite then runs the native
``ALTER TABLE ... DROP COLUMN`` (3.35+) and does not rebuild ``users``. A rebuild would
copy and drop the table, which ``account_session``'s RESTRICT refuses and whose CASCADE
would delete password links and notification preferences. The upgrade's ``add_column``
is likewise native on both tiers. ``downgrade`` drops the table first, then the column.

Data loss on downgrade: every ``google_email`` value and every notification preference
is lost. The email is written again on the next Google sign-in; preferences fall back to
"all on".

Revision ID: 31d64e7c8477
Revises: 93afc46933b9
Create Date: 2026-12-01 10:44:07.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "31d64e7c8477"
down_revision: str | Sequence[str] | None = "93afc46933b9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply this revision."""
    op.add_column(
        "users",
        sa.Column(
            "google_email",
            sa.String(length=254),
            nullable=True,
            comment=(
                "Email reported by the linked Google account, shown only to its owner; "
                "display only, never used to sign in. NULL when none is linked or not yet "
                "recorded."
            ),
        ),
    )
    op.create_table(
        "account_notification_preference",
        sa.Column(
            "user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account the switches belong to.",
        ),
        sa.Column(
            "event_key",
            sa.String(length=64),
            nullable=False,
            comment="Notification event key; valid values come from the application's registry.",
        ),
        sa.Column(
            "in_app_enabled",
            sa.Boolean(),
            nullable=False,
            comment="Whether this event is delivered as an in-app notification.",
        ),
        sa.Column(
            "email_enabled",
            sa.Boolean(),
            nullable=False,
            comment="Whether this event is delivered by email.",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_account_notification_preference_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "user_id", "event_key", name=op.f("pk_account_notification_preference")
        ),
        comment="Per-account notification switches, one row per event key.",
    )


def downgrade() -> None:
    """Revert everything ``upgrade`` did: drop the table, then the column, natively."""
    op.drop_table("account_notification_preference")
    op.drop_column("users", "google_email")
