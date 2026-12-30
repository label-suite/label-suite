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
from sqlalchemy.ext.asyncio import AsyncEngine

__all__ = ["counted_by_hand"]

_EACH_TABLE = """
DO $$ DECLARE name regclass; BEGIN
  FOR name IN SELECT oid FROM pg_class
    WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace ORDER BY relname
  LOOP EXECUTE 'ALTER TABLE ' || name || ' {change}'; END LOOP;
END $$
"""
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
        engine: An engine on the test database; nobody holds a lock on a table, before and after.
    """
    if engine.dialect.name == "sqlite":
        yield
        return
    # First, because a count that is going on ends or is given up for this.
    await _alone(engine, _EACH_TABLE.format(change="SET (autovacuum_enabled = false)"))
    try:
        await _alone(engine, *_AS_JUST_MADE)
        yield
    finally:
        try:
            await _alone(engine, *_AS_JUST_MADE)
        finally:
            await _alone(engine, _EACH_TABLE.format(change="RESET (autovacuum_enabled)"))


async def _alone(engine: AsyncEngine, *statements: str) -> None:
    """Send statements outside of a transaction, which the first two ask for."""
    async with engine.connect() as conn:
        alone = await conn.execution_options(isolation_level="AUTOCOMMIT")
        for statement in statements:
            await alone.execute(text(statement))
