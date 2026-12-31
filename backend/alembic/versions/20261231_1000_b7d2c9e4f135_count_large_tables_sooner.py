"""count large tables sooner

Tells PostgreSQL to count the slots, the records and the review units again once a hundredth of
them has changed, instead of a tenth (next-item-lookup D4; #1479). After some six million rows it
could otherwise not know of a task with 600,000 slots until long after it is done, and plan every
read of it for an empty one. The fixed number of rows it adds to that,
``autovacuum_analyze_threshold``, stays the database's own.

It is a setting of the table: no row, column, index or constraint changes. ``ALTER TABLE ... SET``
is raw SQL (backend-agent-rules B5, exception 2): Alembic has no operation for it and its comparison
does not see it, so ``test_statistics_settings_migration.py`` holds it. PostgreSQL takes a lock for
it that lets everybody read and write, so the service may go on. SQLite has no such setting; there
only the revision moves on.

Data loss: none, in either direction. The downgrade gives the tables back to the database's own
setting; one that somebody had set on them by hand is not kept.

Revision ID: b7d2c9e4f135
Revises: a3f6d08b27c1
Create Date: 2026-12-31 10:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7d2c9e4f135"
down_revision: str | Sequence[str] | None = "a3f6d08b27c1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("task_annotation_assignment", "annotation_record", "annotation_review_unit")
SETTING = "autovacuum_analyze_scale_factor"


def _alter(change: str) -> None:
    if op.get_bind().dialect.name != "postgresql":
        return
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} {change}")


def upgrade() -> None:
    """Upgrade schema."""
    _alter(f"SET ({SETTING} = 0.01)")


def downgrade() -> None:
    """Downgrade schema."""
    _alter(f"RESET ({SETTING})")
