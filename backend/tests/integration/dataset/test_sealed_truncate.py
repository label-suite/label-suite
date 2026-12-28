"""PostgreSQL ``TRUNCATE`` against the dataset tables (05-03-S37).

``TRUNCATE`` fires no row trigger, so each protected table has a statement trigger of its own.
Other tables refer to three of the four (``task_run_item`` to the items, ``task`` and
``task_run_cycle`` to the versions), and PostgreSQL refuses to truncate a table without those
that refer to it before any trigger runs. The cases here use ``CASCADE``, which takes them
along. Append-only tables are among them and refuse too, so the last test switches off every such
trigger the database has but one, to see each one refuse alone. SQLite has no ``TRUNCATE``.
"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import TEST_DATABASE_URL
from tests.integration.dataset_rows import read_rows, write_user, write_version

pytestmark = [
    pytest.mark.integration,
    pytest.mark.postgres,
    pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"),
]

PROTECTED = ("dataset_version", "dataset_import_batch", "dataset_item", "dataset_item_private")
OTHER_TRIGGERS = text(
    "SELECT format('ALTER TABLE %s DISABLE TRIGGER %I', tgrelid::regclass, tgname) FROM pg_trigger"
    " WHERE NOT tgisinternal AND tgtype & 32 <> 0 AND tgrelid <> CAST(:own AS text)::regclass"
)
"""How to switch off what refuses ``TRUNCATE`` (32 in ``tgtype``) on every table but one."""

REFUSED = "dataset tables cannot be truncated"


@pytest.mark.parametrize("tables", ["dataset", "dataset_item, dataset_item_private", *PROTECTED])
async def test_a_dataset_table_is_not_truncated(dataset_engine: AsyncEngine, tables: str) -> None:
    """[05-03-S37] (PostgreSQL, 清空整張表) also when it only arrives through ``CASCADE``."""
    user_id = await write_user(dataset_engine, "truncate@example.test")
    await write_version(dataset_engine, user_id, sealed=True)
    before = await read_rows(dataset_engine)

    with pytest.raises(IntegrityError, match=REFUSED):
        async with dataset_engine.begin() as conn:
            await conn.execute(text(f"TRUNCATE {tables} CASCADE"))

    assert await read_rows(dataset_engine) == before


@pytest.mark.parametrize("table", PROTECTED)
async def test_each_table_is_protected_by_its_own_trigger_alone(
    dataset_engine: AsyncEngine, table: str
) -> None:
    """With every other trigger off it is refused; with its own off too, it is emptied."""
    user_id = await write_user(dataset_engine, "truncate-own@example.test")
    await write_version(dataset_engine, user_id, sealed=True)
    before = await read_rows(dataset_engine)
    truncate = text(f"TRUNCATE {table} CASCADE")

    async with dataset_engine.connect() as conn:
        others = (await conn.scalars(OTHER_TRIGGERS, {"own": table})).all()
        assert len(others) >= len(PROTECTED) - 1
        for switch_off in others:
            await conn.execute(text(switch_off))
        with pytest.raises(IntegrityError, match=REFUSED):
            async with conn.begin_nested():
                await conn.execute(truncate)
        await conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_reject_truncate"))
        await conn.execute(truncate)
        emptied = await conn.scalar(text(f"SELECT count(*) FROM {table}"))  # noqa: S608
        await conn.rollback()

    assert emptied == 0
    assert await read_rows(dataset_engine) == before
