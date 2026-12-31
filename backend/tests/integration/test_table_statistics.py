"""The state of the statistics that tests about plans start from, and what they leave (#1350)."""

import asyncio
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskAnnotationAssignment
from tests.conftest import TEST_DATABASE_URL
from tests.factories.accounts import add_user
from tests.support import table_statistics
from tests.support.closing import exclusion_of
from tests.support.shared_run import add_shared_run
from tests.support.table_statistics import WORK, TablesHeldError, counted_by_hand, taken_for_empty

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


async def test_deleted_work_is_remembered_as_empty_tables(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """``taken_for_empty`` leaves what it says for every table of ``WORK``: no rows, on the pages of
    those that were there."""
    known = text(
        "SELECT relname, reltuples, relpages, pg_relation_size(oid) FROM pg_class"
        " WHERE relname = ANY(:names)"
    )
    async with counted_by_hand(migrated_engine):
        user = await add_user(account_db, email="somebody@example.com", plain=None)
        _, run_id = await add_shared_run(account_db, user.id, items=60, people=6)
        slot = TaskAnnotationAssignment
        first = await account_db.scalar(select(slot.id).where(slot.task_run_id == run_id).limit(1))
        assert first is not None
        account_db.add(await exclusion_of(account_db, first))
        await account_db.commit()
        async with migrated_engine.connect() as conn:
            there = [
                await conn.scalar(text(f"SELECT count(*) FROM {name}"))  # noqa: S608 - our names
                for name in WORK
            ]

        await taken_for_empty(migrated_engine)
        async with migrated_engine.connect() as conn:
            rows = (await conn.execute(known, {"names": [*WORK]})).all()

    assert all(there), there
    assert {name: count for name, count, _, _ in rows} == dict.fromkeys(WORK, 0)
    assert all(pages > 0 and size > 0 for _, _, pages, size in rows), rows


HOLDS = f"UPDATE {PROBE} SET id = id"  # noqa: S608 - a constant of this file


@pytest.fixture
def _soon(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(table_statistics, "LOCK_SECONDS", 1)


@pytest.mark.usefixtures("_soon")
async def test_a_session_that_is_still_open_does_not_hide_why_the_test_failed(
    engine: AsyncEngine,
) -> None:
    """Cleaning waits for the session and the session for the end of the test: it gives up, the
    error is the one of the test, and PostgreSQL counts by itself again."""
    async with asyncio.timeout(20), engine.connect() as held:
        with pytest.raises(ZeroDivisionError) as failed:
            async with counted_by_hand(engine):
                await held.execute(text(HOLDS))
                raise ZeroDivisionError("the reason")
        [note] = failed.value.__notes__
        await held.rollback()

    assert str(failed.value) == "the reason"
    assert "roll it back before counted_by_hand ends" in note
    assert HOLDS in note
    assert (await _known(engine))[3] is True


@pytest.mark.usefixtures("_soon")
@pytest.mark.parametrize("before", [True, False], ids=["before it", "in it"])
async def test_a_session_that_was_forgotten_is_named(engine: AsyncEngine, before: bool) -> None:
    """Nothing else failed, so this does, with the statement of whoever holds the table."""
    async with asyncio.timeout(20), engine.connect() as held:
        if before:
            await held.execute(text(HOLDS))
        with pytest.raises(TablesHeldError, match="close it or roll it back") as failed:
            async with counted_by_hand(engine):
                assert not before
                await held.execute(text(HOLDS))
        await held.rollback()

    assert HOLDS in str(failed.value)
    assert (await _known(engine))[3] is True


@pytest.mark.usefixtures("_soon")
async def test_the_other_tables_are_counted_again_when_one_cannot_be(engine: AsyncEngine) -> None:
    """Not even that may wait for ever: it goes on with the next table."""
    others = text(
        "SELECT count(*) FROM pg_class WHERE 'autovacuum_enabled=false' = ANY(reloptions)"
    )
    async with asyncio.timeout(20), engine.connect() as held:
        with pytest.raises(ZeroDivisionError):
            async with counted_by_hand(engine):
                await held.execute(text(f"LOCK TABLE {PROBE} IN ACCESS EXCLUSIVE MODE"))
                raise ZeroDivisionError
        async with engine.connect() as conn:
            assert (await conn.execute(others)).scalar_one() == 1
        await held.rollback()
