"""The state of the statistics that tests about plans start from (#1350)."""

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

UNIT = "annotation_review_unit"


async def _known(engine: AsyncEngine) -> tuple[int, float, bool]:
    """Return the pages and rows PostgreSQL knows of, and whether it counts by itself."""
    asked = text(
        "SELECT relpages, reltuples, reloptions FROM pg_class WHERE oid = :name ::regclass"
    )
    async with engine.connect() as conn:
        pages, rows, options = (await conn.execute(asked, {"name": UNIT})).one()
    return pages, rows, "autovacuum_enabled=false" not in (options or [])


async def test_a_table_that_was_counted_while_it_was_emptied_is_unknown_again(
    migrated_engine: AsyncEngine,
) -> None:
    """Also when the test inside fails, PostgreSQL counts by itself again afterwards."""
    emptied = "UPDATE pg_class SET relpages = 33, reltuples = 0 WHERE oid = :name ::regclass"
    async with migrated_engine.begin() as conn:
        await conn.execute(text(emptied), {"name": UNIT})
    assert await _known(migrated_engine) == (33, 0, True)

    with pytest.raises(RuntimeError, match="inside"):
        async with counted_by_hand(migrated_engine):
            assert await _known(migrated_engine) == (0, -1, False)
            raise RuntimeError("inside")

    assert (await _known(migrated_engine))[2] is True
