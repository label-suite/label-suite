"""add public column facts

Adds ``dataset_import_batch.public_column_facts`` (data-table-dictionary §四;
annotation-answering D1): the shape of each public column of a source file and whether every
record has a value in it. ``json`` like the other JSON columns of the table, because column
names come from the file and ``jsonb`` refuses ``U+0000``. Nullable: files imported before this
revision stay ``NULL``, which means "never counted" and prefills nothing. They are not counted
now, because that would read every dataset and lift the triggers that protect sealed ones.

The upgrade is one ``ALTER TABLE ... ADD COLUMN`` and the downgrade one ``DROP COLUMN``. Neither
rebuilds the table on either tier: a batch operation on SQLite would lose the triggers. Both
run with sealed versions, because the triggers only look at rows. The triggers name no column,
so they protect the new one as well.

Raw DML (backend-agent-rules B5, exception 3): the one ``DELETE`` matches no row and only makes
the SQLite driver open the transaction, as ``b4e8d1c60a27`` does. Without it the column would
stay dropped when a revision below refuses to step down because there is a dataset, while the
database still names this revision.

Data loss: none on upgrade. Downgrade drops the facts; upgrading again leaves ``NULL``, so those
datasets prefill nothing until their files are uploaded again. Nothing else changes.

Revision ID: c6f2a9d41b73
Revises: b4e8d1c60a27
Create Date: 2026-12-24 01:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c6f2a9d41b73"
down_revision: str | Sequence[str] | None = "b4e8d1c60a27"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add the nullable column; every batch that exists keeps ``NULL``."""
    op.add_column(
        "dataset_import_batch",
        sa.Column(
            "public_column_facts",
            sa.JSON(none_as_null=True),
            nullable=True,
            comment="Shape and completeness of each public column; NULL when never counted.",
        ),
    )


def downgrade() -> None:
    """Drop the column; the counted facts are lost."""
    op.execute("DELETE FROM dataset_import_batch WHERE 1 = 0")
    op.drop_column("dataset_import_batch", "public_column_facts")
