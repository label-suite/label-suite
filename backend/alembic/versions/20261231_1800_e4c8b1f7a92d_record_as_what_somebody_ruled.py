"""record as what somebody ruled

Adds ``ruled_as`` to ``annotation_arbitration_vote`` (leader-rulings D3; data-table-dictionary): an
arbiter, or a project leader because the task has no arbiter who can be used, or because each of
them annotated or reviewed the unit. It is written down because nobody could tell later: the
roster changes. Everything stored so far was ruled by an arbiter, and so is whatever a program of
before writes, which does not name the column; the default says both and stays.

The column is added with its CHECK as a column constraint, the same on both databases, without a
rebuild; the triggers that keep the table append-only and the keys that point at it stay as they
are. It is raw SQL (backend-agent-rules B5, exception 2): ``op.add_column`` adds the CHECK with a
second statement, which SQLite refuses. SQLite also drops such a column together with its CHECK.
PostgreSQL gets the column's comment with ``alter_column``; SQLite keeps no comments.

The service may go on during the upgrade: neither database writes the rows anew, and PostgreSQL
looks at them once for the CHECK.

Everything is one transaction on both databases. On SQLite a statement that changes no row makes
the driver open it before the first DDL. A failure or a killed process leaves the old schema whole,
and the step can simply be run again.

Data loss: none on upgrade. **The downgrade refuses to run**, before it changes anything, while a
project leader's ruling is stored: it would become an arbiter's. On PostgreSQL it takes the table
for itself before it looks (raw SQL, exception 1: SQLAlchemy has no construct for it), so that none
is written in between; SQLite has one writer at a time anyway.

Revision ID: e4c8b1f7a92d
Revises: b7d2c9e4f135
Create Date: 2026-12-31 18:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e4c8b1f7a92d"
down_revision: str | Sequence[str] | None = "b7d2c9e4f135"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "annotation_arbitration_vote"
COLUMN = "ruled_as"
RULED_AS_ALLOWED = "ruled_as IN ('arbiter', 'leader_no_arbiter', 'leader_arbiters_involved')"
COMMENT = (
    "As what somebody ruled: an arbiter, or a project leader for want of an arbiter who could."
)


def _start_transaction() -> None:
    """Send a write that changes no row, because the SQLite driver opens none before a DDL."""
    unit = sa.table("annotation_review_unit", sa.column("review_version", sa.Integer()))
    op.execute(sa.update(unit).where(sa.false()).values(review_version=unit.c.review_version))


def _stop_when_a_leader_ruled() -> None:
    vote = sa.table(TABLE, sa.column(COLUMN, sa.String()))
    count = sa.select(sa.func.count()).select_from(vote).where(vote.c.ruled_as != "arbiter")
    stored = op.get_bind().execute(count).scalar_one()
    if stored:
        raise RuntimeError(
            f"{stored} item(s) a project leader ruled on are stored, which the revision below "
            "would take for an arbiter's; nothing was changed. Restore the backup taken before "
            "the upgrade, or stay on the current revision."
        )


def upgrade() -> None:
    """Add the column; everything stored was ruled by an arbiter."""
    _start_transaction()
    op.execute(
        f"ALTER TABLE {TABLE} ADD COLUMN {COLUMN} VARCHAR(32) DEFAULT 'arbiter' NOT NULL "
        f"CONSTRAINT ck_{TABLE}_ruled_as_allowed CHECK ({RULED_AS_ALLOWED})"
    )
    if op.get_context().dialect.name == "postgresql":
        op.alter_column(
            TABLE,
            COLUMN,
            existing_type=sa.String(32),
            existing_nullable=False,
            existing_server_default=sa.text("'arbiter'"),
            comment=COMMENT,
        )


def downgrade() -> None:
    """Take the column away, unless a project leader ruled."""
    if op.get_context().dialect.name == "postgresql":
        op.execute(f"LOCK TABLE {TABLE} IN ACCESS EXCLUSIVE MODE")
    else:
        _start_transaction()
    _stop_when_a_leader_ruled()
    op.drop_column(TABLE, COLUMN)
