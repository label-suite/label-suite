"""add trial IAA result table

Creates ``task_trial_iaa_result`` of the ``task`` module (data-table-dictionary §六;
iaa-calculation-interface design D2): the complete IAA result of one dry-run round, at most
one per round because the primary key is the foreign key to ``task_trial_round``. Deleting a
round deletes its result.

The revision only runs one ``CREATE TABLE``: no existing table is changed or rebuilt and no
row is written, on either tier. ``result_payload`` is JSONB on PostgreSQL and JSON text on
SQLite, both storing Python ``None`` as SQL ``NULL``. The constraint names are the ones
``NAMING_CONVENTION`` builds, written with ``op.f`` so they stay as they are, and
``tests/unit/test_check_constraints_match_migrations.py`` compares the CHECK condition with
the model. The timestamp column uses ``sa.DateTime(timezone=True)``, the DDL that the
model's ``UtcDateTime`` renders, so this file does not depend on application code.

Data loss: none on upgrade. Downgrade drops the table with every stored result and does not
fail when it holds rows; the rounds stay ``done`` without a result, and upgrading again does
not bring the results back.

Revision ID: 45b142204bb3
Revises: cb38db9c3dd0
Create Date: 2026-12-22 09:27:39.308553
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "45b142204bb3"
down_revision: str | Sequence[str] | None = "cb38db9c3dd0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create ``task_trial_iaa_result``."""
    op.create_table(
        "task_trial_iaa_result",
        sa.Column(
            "trial_round_id",
            sa.Uuid(),
            nullable=False,
            comment="Dry-run round the result belongs to; one result per round.",
        ),
        sa.Column(
            "result_schema_version",
            sa.Integer(),
            nullable=False,
            comment="Format version of result_payload, so older results stay readable.",
        ),
        sa.Column(
            "algorithm_version",
            sa.String(),
            nullable=False,
            comment="Identifiers of the algorithms used, comma-separated; 'none' if no output "
            "counted.",
        ),
        sa.Column(
            "input_digest",
            sa.CHAR(length=64),
            nullable=False,
            comment="Hex SHA-256 of the annotation sources and exclusion rules; holds no answer.",
        ),
        sa.Column(
            "result_payload",
            sa.JSON(none_as_null=True).with_variant(
                postgresql.JSONB(none_as_null=True), "postgresql"
            ),
            nullable=False,
            comment="Metric or uncomputable reason per output type; an object, never JSON null.",
        ),
        sa.Column(
            "computed_at",
            sa.DateTime(timezone=True),
            nullable=False,
            comment="When the computation finished (UTC).",
        ),
        sa.CheckConstraint(
            "result_schema_version >= 1",
            name=op.f("ck_task_trial_iaa_result_result_schema_version_positive"),
        ),
        sa.ForeignKeyConstraint(
            ["trial_round_id"],
            ["task_trial_round.id"],
            name=op.f("fk_task_trial_iaa_result_trial_round_id_task_trial_round"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("trial_round_id", name=op.f("pk_task_trial_iaa_result")),
        comment="Computed IAA of each finished dry-run round; at most one row per round.",
    )


def downgrade() -> None:
    """Drop ``task_trial_iaa_result`` with its rows; nothing else is touched."""
    op.drop_table("task_trial_iaa_result")
