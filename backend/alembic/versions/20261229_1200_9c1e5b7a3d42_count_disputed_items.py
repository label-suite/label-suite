"""count the disputed items of a review

Adds ``dispute_count`` to ``annotation_review_submission_revision`` (annotation-review-submission
D7; data-table-dictionary). The items themselves are worked out from the answers every time; only
their number is stored, so that the disputes of a whole task can be summed up the same way in both
databases.

Both databases add a column with a constant default without writing the table anew, so the triggers
that keep the table append-only stay as they are. There is no CHECK on it: SQLite could not drop
the column again without rebuilding the table, and the triggers with it. The application writes 0
for a settled unit and more for one in dispute.

The downgrade stops while any review is stored. It changes nothing then: without the column the
numbers would be gone, and upgrading again would quietly make each of them 0.

Data loss: none, in either direction. A row that is there before the upgrade gets 0; no release
could send a review.

Revision ID: 9c1e5b7a3d42
Revises: b7e2c94d1a60
Create Date: 2026-12-29 12:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "9c1e5b7a3d42"
down_revision: str | Sequence[str] | None = "b7e2c94d1a60"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "annotation_review_submission_revision"
COLUMN = "dispute_count"


def _start_transaction() -> None:
    """Send a write that changes no row, because the SQLite driver opens none before a DDL."""
    unit = sa.table("annotation_review_unit", sa.column("review_version", sa.Integer()))
    op.execute(sa.update(unit).where(sa.false()).values(review_version=unit.c.review_version))


def _stop_when_a_review_is_stored() -> None:
    stored = (
        op.get_bind().execute(sa.select(sa.func.count()).select_from(sa.table(TABLE))).scalar_one()
    )
    if stored:
        raise RuntimeError(
            f"{stored} review(s) are stored, and the revision below cannot hold how many items "
            "each has in dispute; nothing was changed. Restore the backup taken before the "
            "upgrade, or stay on the current revision."
        )


def upgrade() -> None:
    """Add the number, 0 for whatever is stored."""
    _start_transaction()
    op.add_column(
        TABLE,
        sa.Column(
            COLUMN,
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
            comment="How many items this review left in dispute; 0 when it settled the unit.",
        ),
    )


def downgrade() -> None:
    """Take the number away; stops while any review is stored."""
    _start_transaction()
    _stop_when_a_review_is_stored()
    op.drop_column(TABLE, COLUMN)
