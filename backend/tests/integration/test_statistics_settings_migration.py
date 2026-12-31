"""The revision that lets PostgreSQL count the three large tables sooner (#1483).

Covers the spec ``database-migration`` requirement 「大張的表較早重新統計而且可升可降」, with real
rows on both databases. Alembic's comparison does not see the setting, so this is what holds it.
That PostgreSQL then really counts sooner is measured with 200,000 rows by the case ``recount`` of
``scripts/measure-annotation-reads.mjs``.
"""

import asyncio
from collections.abc import AsyncIterator

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import alembic_config, run_alembic
from tests.integration.conftest import clear_accounts
from tests.integration.exception_rows import write_undecided
from tests.integration.test_arbitration_migration import state
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

REVISION = "b7d2c9e4f135"
BEFORE = "a3f6d08b27c1"
TABLES = ("annotation_record", "annotation_review_unit", "task_annotation_assignment")
SOONER = ["autovacuum_analyze_scale_factor=0.01"]
SETTINGS = text(
    "SELECT relname, reloptions FROM pg_class WHERE relkind = 'r'"
    " AND relnamespace = 'public'::regnamespace AND reloptions IS NOT NULL ORDER BY relname"
)


def test_there_is_one_head_and_the_revision_sits_on_the_exceptions() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database with a few rows at the revision below, and leave an empty head."""
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", BEFORE)
    await write_undecided(db_engine, "statistics")
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)


async def _settings(engine: AsyncEngine) -> dict[str, list[str]]:
    """Return the settings of every table that has any; SQLite knows none."""
    if engine.dialect.name == "sqlite":
        return {}
    async with engine.connect() as conn:
        return {name: options for name, options in await conn.execute(SETTINGS)}


async def test_the_setting_comes_and_goes_and_nothing_else(engine: AsyncEngine) -> None:
    """Scenario: 設定升得上去也降得回來."""
    before, unset = await state(engine), await _settings(engine)
    expected = {} if engine.dialect.name == "sqlite" else dict.fromkeys(TABLES, SOONER)

    seen = []
    for direction, target in (("upgrade", REVISION), ("downgrade", BEFORE), ("upgrade", REVISION)):
        await run_alembic(engine, direction, target)
        # Without the revision itself, which is the last of the three.
        assert (await state(engine))[:2] == before[:2]
        seen.append(await _settings(engine))

    assert unset == {}
    assert seen == [expected, {}, expected]


@pytest.mark.postgres
async def test_nobody_who_writes_has_to_wait(engine: AsyncEngine) -> None:
    """The service may go on: whoever is in the middle of a write holds this up in no direction."""
    if engine.dialect.name == "sqlite":
        pytest.skip("SQLite changes nothing here")
    async with engine.connect() as writing:
        for table in TABLES:
            await writing.execute(text(f"LOCK TABLE {table} IN ROW EXCLUSIVE MODE"))
        async with asyncio.timeout(30):
            await run_alembic(engine, "upgrade", REVISION)
            await run_alembic(engine, "downgrade", BEFORE)
        await writing.rollback()
