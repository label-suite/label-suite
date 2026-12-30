"""What PostgreSQL knows of the tables, decided by the test and by nobody else (#1350).

PostgreSQL counts a table by itself once much of it has changed. While a suite runs that can be
between two tests: the tables are empty then, but still have the pages of the deleted rows. It keeps
"no rows on so many pages", and takes a table to stay empty however many rows are written after
that, until it counts again. A table that was never counted, or has no pages, or was counted with
rows in it, is judged by its size instead. So a test about plans says for itself when anything is
counted.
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
_FORGET = (
    "UPDATE pg_class SET relpages = 0, reltuples = -1"
    " WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace",
    "DELETE FROM pg_statistic WHERE starelid IN (SELECT oid FROM pg_class"
    " WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace)",
)
"""As for tables that were just made; ``-1`` says that nobody has counted."""


@asynccontextmanager
async def counted_by_hand(engine: AsyncEngine) -> AsyncIterator[None]:
    """Let PostgreSQL know nothing of any table, and count none until it is told to ``ANALYZE``.

    SQLite counts nothing by itself. Needs a superuser, as the test databases have.

    Args:
        engine: An engine on the test database; nobody holds a lock on a table.
    """
    if engine.dialect.name == "sqlite":
        yield
        return
    async with engine.begin() as conn:
        # First, because a count that is going on ends or is given up for this.
        await conn.execute(text(_EACH_TABLE.format(change="SET (autovacuum_enabled = false)")))
        for statement in _FORGET:
            await conn.execute(text(statement))
    try:
        yield
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(_EACH_TABLE.format(change="RESET (autovacuum_enabled)")))
