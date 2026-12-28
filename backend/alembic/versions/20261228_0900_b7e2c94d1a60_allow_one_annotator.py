"""allow one annotator per item

Lowers the least number of annotators from 2 to 1 in the CHECK of ``task`` and in that of
``task_sample_snapshot`` (single-annotator design D1 and D2). The names of both CHECKs, the
default of 2 and every row stay as they are, and nothing is filled in: whatever is stored is 2 or
more.

**SQLite** cannot change a CHECK. Rebuilding does not work here: other tables point at both of
these with ``RESTRICT``, so the old one cannot be dropped while foreign keys are on, putting the
check off only moves the failure to the commit, and turning the keys off needs to happen outside
the transaction. A new column in the place of the old one does not work either, because the CHECK
of the list stands on the table. So the stored definition is edited (raw SQL, backend-agent-rules
B5, exception 1; "Making Other Kinds Of Table Schema Changes" in SQLite's documentation, for
changes that leave the stored rows as they are). The CHECK has to be there exactly once in both
definitions, or nothing is changed. ``schema_version`` goes up, so that every open connection
reads the definitions again. Then the whole database is looked at, with ``integrity_check`` and
``foreign_key_check``. Everything is one transaction: a failure takes all of it back, and the step
can be done again.

The downgrade stops while any task, archived ones too, or any list of a published round has less
than 2. It changes nothing then. Writing 2 instead would change a setting somebody chose, and a
published list would no longer say how many people its items were given to.

Data loss: none, in either direction.

Revision ID: b7e2c94d1a60
Revises: f4b7d2c81e63
Create Date: 2026-12-28 09:00:00.000000
"""

from collections.abc import Collection, Mapping, Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b7e2c94d1a60"
down_revision: str | Sequence[str] | None = "f4b7d2c81e63"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


OLD_MINIMUM = "min_annotators >= 2"
NEW_MINIMUM = "min_annotators >= 1"

CHECKS = {
    "task": "ck_task_min_annotators_minimum",
    "task_sample_snapshot": "ck_task_sample_snapshot_min_annotators_minimum",
}
"""Each table and the name of its CHECK."""

COMMENTS = {
    "task": (
        "Fewest annotators per record; at least 2, and 2 for every task at first.",
        "Fewest annotators per record; at least 1, and 2 for every task at first.",
    ),
    "task_sample_snapshot": (
        "Fewest annotators per item, frozen at publication; at least 2.",
        "Fewest annotators per item, frozen at publication; at least 1.",
    ),
}
"""The comment of each column, before and after; PostgreSQL only."""


def _is_sqlite() -> bool:
    name = op.get_context().dialect.name
    if name not in {"postgresql", "sqlite"}:
        raise NotImplementedError(f"the least number of annotators is not written for {name}")
    return name == "sqlite"


def _definitions() -> Mapping[str, str]:
    """Return the text of every table, index and trigger of a SQLite database by its name."""
    rows = op.get_bind().exec_driver_sql(
        "SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL"
    )
    return {name: sql for name, sql in rows}


def _edit_definitions(old: str, new: str) -> None:
    """Change the CHECK in the stored definition of both tables on SQLite, or nothing at all."""
    connection = op.get_bind()
    stored = _definitions()
    edited = {}
    for table, name in CHECKS.items():
        text = f"CONSTRAINT {name} CHECK ({old})"
        if stored[table].count(text) != 1:
            raise RuntimeError(
                f"the definition of {table} is not the one that was expected; nothing was changed"
            )
        edited[table] = stored[table].replace(text, f"CONSTRAINT {name} CHECK ({new})")
    number = connection.exec_driver_sql("PRAGMA schema_version").scalar_one()
    connection.exec_driver_sql("PRAGMA writable_schema = ON")
    try:
        for table, definition in edited.items():
            connection.exec_driver_sql(
                "UPDATE sqlite_master SET sql = ? WHERE type = 'table' AND name = ?",
                (definition, table),
            )
        # Every connection reads the definitions again when this number is another one.
        connection.exec_driver_sql(f"PRAGMA schema_version = {number + 1}")
    finally:
        connection.exec_driver_sql("PRAGMA writable_schema = OFF")


def _prove(names: Collection[str]) -> None:
    """Raise, and so take everything back, unless the SQLite database is whole.

    Args:
        names: Every table, index and trigger there has to be, and no other.
    """
    connection = op.get_bind()
    problems = [row[0] for row in connection.exec_driver_sql("PRAGMA integrity_check")]
    if problems != ["ok"]:
        raise RuntimeError(f"the integrity check failed: {problems[0]}")
    if connection.exec_driver_sql("PRAGMA foreign_key_check").first() is not None:
        raise RuntimeError("a foreign key points at no row")
    if set(_definitions()) != set(names):
        raise RuntimeError("a table, an index or a trigger is missing or new")


def _change(old: str, new: str, comment: int) -> None:
    """Write the CHECK ``new`` in the place of ``old`` on both tables.

    Args:
        old: The condition that is there.
        new: The condition to write.
        comment: Which of the two comments goes with ``new``.
    """
    if _is_sqlite():
        before = set(_definitions())
        _edit_definitions(old, new)
        _prove(before)
        return
    # PostgreSQL alters no table that still has deferred checks to make.
    op.execute("SET CONSTRAINTS ALL IMMEDIATE")
    op.execute("SET CONSTRAINTS ALL DEFERRED")
    for table, name in CHECKS.items():
        op.drop_constraint(op.f(name), table, type_="check")
        op.create_check_constraint(op.f(name), table, new)
        texts = COMMENTS[table]
        op.alter_column(
            table,
            "min_annotators",
            comment=texts[comment],
            existing_comment=texts[1 - comment],
        )


def _start_transaction() -> None:
    """Send a write that changes no row, because the SQLite driver opens none before a PRAGMA."""
    task = sa.table("task", sa.column("min_annotators", sa.Integer()))
    op.execute(sa.update(task).where(sa.false()).values(min_annotators=task.c.min_annotators))


def _stop_when_there_is_a_one() -> None:
    connection = op.get_bind()
    tasks, lists = [
        connection.execute(
            sa.select(sa.func.count())
            .select_from(sa.table(name))
            .where(sa.column("min_annotators", sa.Integer()) < 2)
        ).scalar_one()
        for name in CHECKS
    ]
    if tasks or lists:
        raise RuntimeError(
            f"{tasks} task(s) and {lists} sample list(s) of published rounds need fewer than 2 "
            "annotators, which the revision below cannot hold; nothing was changed. Restore the "
            "backup taken before the upgrade, or stay on the current revision."
        )


def upgrade() -> None:
    """Let both tables hold a least number of 1."""
    _start_transaction()
    _change(OLD_MINIMUM, NEW_MINIMUM, 1)


def downgrade() -> None:
    """Take the 1 back; stops while any task or list has it."""
    _start_transaction()
    _stop_when_there_is_a_one()
    _change(NEW_MINIMUM, OLD_MINIMUM, 0)
