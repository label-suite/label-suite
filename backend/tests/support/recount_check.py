"""Shows that PostgreSQL counts a large table again after one percent of it has changed, and would
not without the setting (spec database-migration "超過百分之一就重新統計"; #1483).

``scripts/measure-annotation-reads.mjs`` runs it for the case ``recount`` against a stack of its own
with 200,000 records, where nothing has switched the counting off:
``python -m tests.support.recount_check``. It changes the records' times and takes the setting off
the table for a while, so it is for a database that is thrown away. It takes up to six times
``autovacuum_naptime``, which is six minutes by default.
"""

import asyncio
import json
import sys
import time

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_engine

__all__ = ["check"]

TABLE = "annotation_record"
CHANGED = 3_000
SETTING = "autovacuum_analyze_scale_factor"
_SETTINGS = text(
    "SELECT name, setting::float FROM pg_settings WHERE name = ANY(ARRAY["
    "'autovacuum_analyze_threshold', 'autovacuum_analyze_scale_factor', 'autovacuum_naptime'])"
)
_ROWS = text("SELECT reltuples, reloptions FROM pg_class WHERE oid = to_regclass(:name)")
_CHANGE = text(
    f"UPDATE {TABLE} SET saved_at = saved_at WHERE id IN"  # noqa: S608 - names of our own
    f" (SELECT id FROM {TABLE} LIMIT :changed)"
)
_COUNTED = text(
    "SELECT autoanalyze_count FROM pg_stat_user_tables WHERE relid = to_regclass(:name)"
)


async def _counts(conn: AsyncConnection) -> int:
    return int(await conn.scalar(_COUNTED, {"name": TABLE}) or 0)


async def _counted_within(conn: AsyncConnection, changed: int, seconds: float) -> float | None:
    """Change some rows right after a count; return when PostgreSQL counted them, if it did."""
    await conn.execute(text(f"ANALYZE {TABLE}"))
    # What a session did reaches the numbers of the whole database about a second later.
    await asyncio.sleep(2)
    before, started = await _counts(conn), time.monotonic()
    result = await conn.execute(_CHANGE, {"changed": changed})
    assert result.rowcount == changed
    while time.monotonic() - started < seconds:
        if await _counts(conn) > before:
            return time.monotonic() - started
        await asyncio.sleep(1)
    return None


async def check(engine: AsyncEngine, changed: int = CHANGED) -> dict[str, float]:
    """Return how long PostgreSQL took to count again, and how long it did not without the setting.

    Args:
        engine: An engine on a PostgreSQL database as the owner of the tables.
        changed: How many rows to change: more than the threshold with the setting, fewer than
            the one without.

    Raises:
        RuntimeError: It does not count by itself at all, the number of rows proves nothing, or it
            counted when it should not have, or the other way round.
    """
    async with engine.connect() as raw:
        conn = await raw.execution_options(isolation_level="AUTOCOMMIT")
        if await conn.scalar(text("SHOW autovacuum")) != "on":
            raise RuntimeError("autovacuum is off, so nothing is counted")
        await conn.execute(text(f"ANALYZE {TABLE}"))
        known = {name: value for name, value in await conn.execute(_SETTINGS)}
        rows, options = (await conn.execute(_ROWS, {"name": TABLE})).one()
        own = [each.partition("=")[2] for each in options or () if each.startswith(f"{SETTING}=")]
        if not own:
            raise RuntimeError(f"{TABLE} has no setting of its own")
        least = known["autovacuum_analyze_threshold"]
        sooner, later = least + float(own[0]) * rows, least + known[SETTING] * rows
        if not sooner < changed < later:
            raise RuntimeError(f"{changed} rows are not between {sooner:.0f} and {later:.0f}")
        patience = 3 * known["autovacuum_naptime"]

        took = await _counted_within(conn, changed, patience)
        if took is None:
            raise RuntimeError(f"{TABLE} was not counted again within {patience:.0f} s")
        await conn.execute(text(f"ALTER TABLE {TABLE} RESET ({SETTING})"))
        try:
            early = await _counted_within(conn, changed, patience)
        finally:
            await conn.execute(text(f"ALTER TABLE {TABLE} SET ({SETTING} = {own[0]})"))
        if early is not None:
            raise RuntimeError(f"{TABLE} was counted without the setting as well")
        return {"counted again": took, "not without the setting": patience}


async def main() -> None:
    engine = create_engine(DatabaseSettings())
    try:
        print(json.dumps(await check(engine, *map(int, sys.argv[1:2]))))
    finally:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
