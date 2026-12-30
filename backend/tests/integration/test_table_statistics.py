"""The state of the statistics that tests about plans start from, and what they leave (#1350)."""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import TEST_DATABASE_URL
from tests.support.table_statistics import counted_by_hand

pytestmark = [
    pytest.mark.integration,
    pytest.mark.postgres,
    pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"),
]

PROBE = "statistics_probe"


@pytest.fixture
async def engine(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the database with a table that had very many rows and was counted with two."""
    async with migrated_engine.connect() as conn:
        alone = await conn.execution_options(isolation_level="AUTOCOMMIT")
        for statement in (
            f"DROP TABLE IF EXISTS {PROBE}",
            f"CREATE TABLE {PROBE} (id int PRIMARY KEY)",
            f"INSERT INTO {PROBE} SELECT generate_series(1, 20000)",
            f"DELETE FROM {PROBE} WHERE id > 2",  # noqa: S608 - a constant of this file
            f"VACUUM ANALYZE {PROBE}",
        ):
            await alone.execute(text(statement))
        try:
            yield migrated_engine
        finally:
            await alone.execute(text(f"DROP TABLE {PROBE}"))


async def _known(engine: AsyncEngine) -> tuple[float, int, int, bool]:
    """Return the rows PostgreSQL knows of, the columns it knows something about, the pages of the
    index, and whether it counts by itself."""
    asked = """
        SELECT reltuples, (SELECT count(*) FROM pg_statistic WHERE starelid = it.oid),
            pg_relation_size(CAST(:name || '_pkey' AS regclass)) / 8192, reloptions
        FROM pg_class AS it WHERE relname = :name
    """
    async with engine.connect() as conn:
        rows, columns, pages, options = (await conn.execute(text(asked), {"name": PROBE})).one()
    return rows, columns, pages, "autovacuum_enabled=false" not in (options or [])


async def test_a_table_is_as_if_just_made_before_and_after(engine: AsyncEngine) -> None:
    """A test about plans finds nothing of what ran before it, and leaves nothing behind either,
    also when it fails: then PostgreSQL counts by itself again."""
    rows, columns, pages, counts = await _known(engine)
    assert (rows, columns, counts) == (2, 1, True)
    assert pages > 50

    with pytest.raises(RuntimeError, match="inside"):
        async with counted_by_hand(engine):
            assert await _known(engine) == (-1, 0, 2, False)
            async with engine.begin() as conn:
                more = f"INSERT INTO {PROBE} SELECT generate_series(3, 20000)"  # noqa: S608
                await conn.execute(text(more))
                await conn.execute(text(f"DELETE FROM {PROBE} WHERE id > 2"))  # noqa: S608
                await conn.execute(text(f"ANALYZE {PROBE}"))
            raise RuntimeError("inside")

    assert await _known(engine) == (-1, 0, 2, True)
