"""add task guideline confirmation

Creates ``task_guideline_confirmation`` (data-table-dictionary §五; annotation-workspace-
instructions D6): that an account confirmed having read a guideline version. Four required
columns; a unique key on the account and the version (at most one confirmation of each), and
restricting foreign keys to ``users`` and ``task_guideline_version``. The table is created empty.

The upgrade is one ``CREATE TABLE`` and the downgrade one ``DROP TABLE``, identical on SQLite
and PostgreSQL; no existing table is rebuilt or touched. The downgrade deletes the rows first:
on SQLite only a data statement opens the transaction (raw DML, backend-agent-rules B5,
exception 1). Without it the table would stay dropped when a revision below refuses to step
down because there is a dataset, while the database still names this revision. This revision
depends on its parent only through the referenced tables, so it can be re-parented.

Data loss: none on upgrade. Downgrade drops the table, so every confirmation is lost and
everybody is asked to read the instructions once more. Nothing else changes.

Revision ID: d8b4f6a21c95
Revises: c6f2a9d41b73
Create Date: 2026-12-24 10:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d8b4f6a21c95"
down_revision: str | Sequence[str] | None = "c6f2a9d41b73"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create the empty ``task_guideline_confirmation``."""
    op.create_table(
        "task_guideline_confirmation",
        sa.Column("id", sa.Uuid(), nullable=False, comment="Confirmation identifier."),
        sa.Column(
            "user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that confirmed; only its own requests read the row.",
        ),
        sa.Column(
            "guideline_version_id",
            sa.Uuid(),
            nullable=False,
            comment="Guideline version that was read; it also tells the task.",
        ),
        sa.Column(
            "confirmed_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When it was first confirmed (UTC).",
        ),
        sa.ForeignKeyConstraint(
            ["guideline_version_id"],
            ["task_guideline_version.id"],
            name="fk_task_guideline_confirmation_guideline_version",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_task_guideline_confirmation_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_guideline_confirmation")),
        sa.UniqueConstraint(
            "user_id",
            "guideline_version_id",
            name="uq_task_guideline_confirmation_user_id_guideline_version_id",
        ),
        comment="Guideline versions an account confirmed having read; one row for each.",
    )


def downgrade() -> None:
    """Drop ``task_guideline_confirmation`` with its rows; nothing else is touched."""
    op.execute("DELETE FROM task_guideline_confirmation")
    op.drop_table("task_guideline_confirmation")
