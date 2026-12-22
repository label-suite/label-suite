"""add task target agreement overrides

Adds ``task.target_agreement_overrides`` (data-table-dictionary §五; iaa-metric-registry
design D3): the target agreement thresholds a project owner filled in, a JSON object that
maps an output-type key to a number. The column is ``NOT NULL`` with the server default
``{}``, JSONB on PostgreSQL and JSON text on SQLite, both storing Python ``None`` as SQL
``NULL`` (so a ``NULL`` is refused rather than stored as a JSON ``null``). The range 0 to 1
is checked by the application, not by a CHECK.

The upgrade is one ``ALTER TABLE ... ADD COLUMN`` and the downgrade one ``DROP COLUMN``.
Neither rebuilds ``task`` on either tier, so both run with rows in ``task``, and the
references to ``task`` and the deferred composite foreign keys on it are untouched.
Existing tasks read ``{}`` after the upgrade.

Data loss: none on upgrade. Downgrade drops the column, so every stored target threshold is
lost; upgrading again gives every task ``{}``, not the thresholds that were dropped. No other
column changes.

Revision ID: 8d09a515c4bb
Revises: 45b142204bb3
Create Date: 2026-12-22 14:03:10.000000
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "8d09a515c4bb"
down_revision: str | Sequence[str] | None = "45b142204bb3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _json() -> sa.types.TypeEngine[Any]:
    return sa.JSON(none_as_null=True).with_variant(
        postgresql.JSONB(none_as_null=True), "postgresql"
    )


def upgrade() -> None:
    """Add ``task.target_agreement_overrides`` with the default ``{}``."""
    op.add_column(
        "task",
        sa.Column(
            "target_agreement_overrides",
            _json(),
            server_default=sa.text("'{}'"),
            nullable=False,
            comment=(
                "Target agreement thresholds the project owner filled in, as an object that "
                "maps an output-type key to a number from 0 to 1; a missing key means none."
            ),
        ),
    )


def downgrade() -> None:
    """Drop the column; every stored target threshold is lost."""
    op.drop_column("task", "target_agreement_overrides")
