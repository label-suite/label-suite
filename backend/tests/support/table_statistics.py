"""What PostgreSQL knows of the tables, decided by the test and by nobody else (#1350).

PostgreSQL counts a table by itself once much of it has changed. While a suite runs that can be
between two tests: the tables are empty then, but still have the pages of the deleted rows. It keeps
"no rows on so many pages", and takes a table to stay empty however many rows are written after
that, until it counts again. A table that was never counted, or has no pages, or was counted with
rows in it, is judged by its size instead. The indexes remember
as well: they keep the pages of everything that was ever in them, a vacuum does not make them
smaller, and beside two rows an index of fifty old pages looks dearer than a worse one of ten. So
a test about plans starts from tables as they were just made, says for itself when anything is
counted, and leaves the same behind.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

__all__ = ["LOCK_SECONDS", "WORK", "TablesHeldError", "counted_by_hand", "taken_for_empty"]

LOCK_SECONDS = 5
"""How long cleaning may wait for a table; without a limit it waits for ever for a session that is
closed only once the tables are clean."""
_LOCK_NOT_AVAILABLE = "55P03"
_IN_A_TRANSACTION = text(
    "SELECT left(query, 120) FROM pg_stat_activity"
    " WHERE datname = current_database() AND state LIKE 'idle in transaction%'"
)


class TablesHeldError(RuntimeError):
    """A table could not be cleaned, because a session of the test still holds it."""


_EACH_TABLE = """
DO $$ DECLARE name regclass; BEGIN
  FOR name IN SELECT oid FROM pg_class
    WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace ORDER BY relname
  LOOP
    BEGIN
      EXECUTE 'ALTER TABLE ' || name || ' {change}';
    EXCEPTION WHEN lock_not_available THEN
      RAISE WARNING 'autovacuum of % is as it was: somebody holds the table', name;
    END;
  END LOOP;
END $$
"""
"""One table after the other, so that one somebody holds does not keep the others from it."""
_AS_JUST_MADE = (
    "VACUUM",
    "REINDEX SCHEMA public",
    # REINDEX has counted the tables; ``-1`` says that nobody has.
    "UPDATE pg_class SET relpages = 0, reltuples = -1"
    " WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace",
    "DELETE FROM pg_statistic WHERE starelid IN (SELECT oid FROM pg_class"
    " WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace)",
)
"""What takes the pages of deleted rows out of the tables and the indexes and forgets the rest."""


@asynccontextmanager
async def counted_by_hand(engine: AsyncEngine) -> AsyncIterator[None]:
    """Give PostgreSQL tables as if just made, and count none until it is told to ``ANALYZE``.

    It is the same afterwards, so what comes next does not depend on this either. Rows that are
    there stay. SQLite counts nothing by itself. Needs a superuser, as the test databases have.

    Args:
        engine: An engine on the test database. Close or roll back every session before the end,
            also when the test fails.

    Raises:
        TablesHeldError: Somebody holds a table. After an error of the test it is a note to that
            error instead.
    """
    if engine.dialect.name == "sqlite":
        yield
        return
    try:
        # First, because a count that is going on ends or is given up for this.
        await _alone(engine, _EACH_TABLE.format(change="SET (autovacuum_enabled = false)"))
        await _alone(engine, *_AS_JUST_MADE)
        try:
            yield
        except BaseException as error:
            try:
                await _alone(engine, *_AS_JUST_MADE)
            except TablesHeldError as held:
                error.add_note(str(held))
            raise
        await _alone(engine, *_AS_JUST_MADE)
    finally:
        await _alone(engine, _EACH_TABLE.format(change="RESET (autovacuum_enabled)"))


WORK = (
    "annotation_history_event",
    "annotation_review_unit",
    "annotation_record",
    "task_annotation_exclusion",
    "task_annotation_assignment",
)
"""What publishing and annotating a run write, in an order that leaves no row without its slot."""


async def taken_for_empty(engine: AsyncEngine) -> None:
    """Delete all work there is and let PostgreSQL count the tables, which keep their pages.

    It takes them to stay empty from then on, whatever is written, until it counts again: the worst
    it can know, because every index looks as good as any other then. Call it within
    ``counted_by_hand``, which makes the tables as new at its end. SQLite counts nothing.

    Args:
        engine: An engine on the test database, as a superuser: some of these rows are never
            deleted, so what refuses it is switched off for this one transaction.
    """
    if engine.dialect.name == "sqlite":
        return
    async with engine.begin() as conn:
        await conn.execute(text("SET LOCAL session_replication_role = replica"))
        for name in WORK:
            await conn.execute(text(f"DELETE FROM {name}"))  # noqa: S608 - names of our own
    await _alone(engine, *(f"ANALYZE {name}" for name in WORK))


async def _alone(engine: AsyncEngine, *statements: str) -> None:
    """Send statements outside of a transaction, which the first two ask for.

    Raises:
        TablesHeldError: One of them did not get a table within ``LOCK_SECONDS``.
    """
    async with engine.connect() as conn:
        alone = await conn.execution_options(isolation_level="AUTOCOMMIT")
        await alone.execute(text(f"SET lock_timeout = '{LOCK_SECONDS}s'"))
        try:
            for statement in statements:
                await alone.execute(text(statement))
        except DBAPIError as error:
            if getattr(error.orig, "sqlstate", None) != _LOCK_NOT_AVAILABLE:
                raise
            holding = (await alone.scalars(_IN_A_TRANSACTION)).all()
            raise TablesHeldError(
                f"the tables could not be cleaned within {LOCK_SECONDS} s, because a session of the"
                " test holds one of them: close it or roll it back before counted_by_hand ends."
                f" Still in a transaction, by their last statement: {holding}"
            ) from error
        finally:
            # The connection goes back to the pool.
            await alone.execute(text("RESET lock_timeout"))
