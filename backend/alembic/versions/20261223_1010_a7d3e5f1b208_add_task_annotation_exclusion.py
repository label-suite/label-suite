"""add task annotation exclusion

Creates ``task_annotation_exclusion`` (data-table-dictionary §七; task-lifecycle
system-design L4): the irrevocable evidence that a project owner excluded one annotation
slot. Five required columns; a unique key on ``assignment_id`` (at most one exclusion per
slot), restricting foreign keys to ``task_annotation_assignment`` and ``users``, and a CHECK
that ``reason`` is not the empty string. The table is created empty and only read for now.

The upgrade is one ``CREATE TABLE`` and the downgrade one ``DROP TABLE``, identical on SQLite
and PostgreSQL; no existing table is rebuilt or touched. The downgrade deletes the rows first:
on SQLite only a data statement opens the transaction (raw DML, backend-agent-rules B5,
exception 1). Without it the table would stay dropped when the revision below refuses to step
down because there is a dataset, while the database still names this revision. This revision
depends on its parent only through the referenced tables, so it can be re-parented.

Data loss: none on upgrade. Downgrade drops the table, so every exclusion is lost, and the
excluded slots then count as unassigned again. Do not step down once exclusions are written.

Revision ID: a7d3e5f1b208
Revises: a7c3e5190b42
Create Date: 2026-12-23 10:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7d3e5f1b208"
down_revision: str | Sequence[str] | None = "a7c3e5190b42"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create the empty ``task_annotation_exclusion``."""
    op.create_table(
        "task_annotation_exclusion",
        sa.Column(
            "id",
            sa.Uuid(),
            nullable=False,
            comment="Exclusion record identifier.",
        ),
        sa.Column(
            "assignment_id",
            sa.Uuid(),
            nullable=False,
            comment="Annotation slot that was excluded; at most one exclusion per slot.",
        ),
        sa.Column(
            "excluded_by_user_id",
            sa.Uuid(),
            nullable=False,
            comment="Account that excluded the slot.",
        ),
        sa.Column(
            "excluded_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the slot was excluded (UTC).",
        ),
        sa.Column(
            "reason",
            sa.String(),
            nullable=False,
            comment="Why the slot was excluded; required and not empty.",
        ),
        sa.CheckConstraint(
            "reason <> ''", name=op.f("ck_task_annotation_exclusion_reason_not_empty")
        ),
        sa.ForeignKeyConstraint(
            ["assignment_id"],
            ["task_annotation_assignment.id"],
            name="fk_task_annotation_exclusion_assignment",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["excluded_by_user_id"],
            ["users.id"],
            name=op.f("fk_task_annotation_exclusion_excluded_by_user_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_task_annotation_exclusion")),
        sa.UniqueConstraint("assignment_id", name="uq_task_annotation_exclusion_assignment_id"),
        comment="Irrevocable exclusions of annotation slots; at most one row per slot.",
    )


def downgrade() -> None:
    """Drop ``task_annotation_exclusion`` with its rows; nothing else is touched."""
    op.execute("DELETE FROM task_annotation_exclusion")
    op.drop_table("task_annotation_exclusion")
