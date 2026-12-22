"""add task current run cycle

Adds ``task.current_run_cycle_id`` (data-table-dictionary §五; trial-rounds design D6): the
publication cycle a task is in, a nullable foreign key to ``task_run_cycle.id`` that is
checked on commit, because a publication writes the task and its new cycle in one
transaction and the two tables refer to each other.

The column is added with one raw DDL statement that carries the foreign key as a column
constraint, the same on SQLite and PostgreSQL. ``op.add_column`` cannot do it: it adds the
constraint with a second statement, which SQLite refuses, and its ``inline_references``
leaves out the constraint name. ``task`` is not rebuilt on either tier, so both directions
run with rows in ``task`` and the references to it are untouched. The key is on the cycle
alone, not on ``(id, current_run_cycle_id)``, because SQLite's ``ADD COLUMN`` takes no
composite key; the writer keeps the cycle within the task. PostgreSQL gets the column's
comment with ``alter_column``; SQLite keeps no comments.

The SQL comment at the end of that statement matters on SQLite. SQLAlchemy reads a foreign
key's name and deferral there by matching ``CONSTRAINT ... FOREIGN KEY (...) REFERENCES``
in the stored DDL, which a column constraint never matches, so the key would come back
unnamed and not deferred, and every autogenerate and drift check would report it as
changed. The comment repeats the key in the form that is matched; SQLite keeps it with the
column and drops it with the column. The database enforces only the real constraint.

Existing tasks are filled from ``task_run_cycle``: a completed task gets its last cycle, any
other task the cycle that is still open, and a task without one stays ``NULL``. No other
column changes, ``updated_at`` included. The filled rows leave a deferred check pending, and
PostgreSQL refuses to alter a table with pending checks, so the check is run at once there
and the constraint is then deferred again; a later revision in the same transaction can
still alter ``task``.

Data loss: none. Downgrade drops the column, and with it the foreign key; upgrading again
derives the same values from the cycles.

Revision ID: e2c94b7d10a6
Revises: 8d09a515c4bb
Create Date: 2026-12-22 17:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e2c94b7d10a6"
down_revision: str | Sequence[str] | None = "8d09a515c4bb"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CURRENT_CYCLE_FK = "fk_task_current_run_cycle_id_task_run_cycle"
CURRENT_CYCLE_COMMENT = (
    "Current publication cycle, a deferred foreign key; NULL before the first publication "
    "and after going back to draft, and the last cycle once completed."
)

_task = sa.table(
    "task",
    sa.column("id", sa.Uuid()),
    sa.column("status", sa.String()),
    sa.column("current_run_cycle_id", sa.Uuid()),
)
_cycle = sa.table(
    "task_run_cycle",
    sa.column("id", sa.Uuid()),
    sa.column("task_id", sa.Uuid()),
    sa.column("cycle_no", sa.Integer()),
    sa.column("closed_at", sa.DateTime(timezone=True)),
)


def _fill_existing_tasks() -> None:
    """Point completed tasks at their last cycle and the others at their open cycle."""
    of_task = sa.select(_cycle.c.id).where(_cycle.c.task_id == _task.c.id).correlate(_task)
    last_cycle = of_task.order_by(_cycle.c.cycle_no.desc()).limit(1)
    open_cycle = of_task.where(_cycle.c.closed_at.is_(None))
    completed = _task.c.status == "completed"
    for is_kind, cycle in ((completed, last_cycle), (~completed, open_cycle)):
        op.execute(
            _task.update()
            .where(is_kind, cycle.exists())
            .values(current_run_cycle_id=cycle.scalar_subquery())
        )


def upgrade() -> None:
    """Add ``task.current_run_cycle_id`` and fill it from the existing cycles."""
    dialect = op.get_context().dialect
    is_postgresql = dialect.name == "postgresql"
    references = "REFERENCES task_run_cycle (id) DEFERRABLE INITIALLY DEFERRED"
    op.execute(
        f"ALTER TABLE task ADD COLUMN current_run_cycle_id {sa.Uuid().compile(dialect=dialect)} "
        f"CONSTRAINT {CURRENT_CYCLE_FK} {references} "
        f"/* CONSTRAINT {CURRENT_CYCLE_FK} FOREIGN KEY (current_run_cycle_id) {references} */"
    )
    if is_postgresql:
        op.alter_column(
            "task",
            "current_run_cycle_id",
            existing_type=sa.Uuid(),
            existing_nullable=True,
            comment=CURRENT_CYCLE_COMMENT,
        )
    _fill_existing_tasks()
    if is_postgresql:
        op.execute(f"SET CONSTRAINTS {CURRENT_CYCLE_FK} IMMEDIATE")
        op.execute(f"SET CONSTRAINTS {CURRENT_CYCLE_FK} DEFERRED")


def downgrade() -> None:
    """Drop the column with its foreign key; the values can be derived again."""
    op.drop_column("task", "current_run_cycle_id")
