"""PostgreSQL races between sealing a version and writing below it (05-03-S37).

Two real connections: one holds its change uncommitted while the other is seen waiting for it
in ``pg_stat_activity``. The foreign keys do not make them wait (sealing changes no key
column), only the triggers' ``FOR SHARE`` does. SQLite has one writer for the whole file, so
the two transactions cannot overlap there; what a write meets after the sealing is covered in
``test_sealed_immutable.py``.
"""

import asyncio
from collections.abc import Callable

import pytest
from sqlalchemy import Executable, delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from tests.conftest import TEST_DATABASE_URL
from tests.integration.dataset_rows import (
    DatasetRows,
    batch_row,
    item_row,
    private_row,
    read_rows,
    seal,
    write_user,
    write_version,
)
from tests.support.task_lock import until_one_waits

pytestmark = [
    pytest.mark.integration,
    pytest.mark.postgres,
    pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"),
]

WRITES: dict[str, Callable[[DatasetRows], Executable]] = {
    "add a batch": lambda rows: insert(DatasetImportBatch).values(
        batch_row(rows.version_id, rows.user_id, source_ordinal=2)
    ),
    "add an item": lambda rows: insert(DatasetItem).values(
        item_row(rows.batch_id, source_row_no=3)
    ),
    "add a private row": lambda rows: insert(DatasetItemPrivate).values(
        private_row(rows.bare_item_id)
    ),
    "change a batch": lambda rows: (
        update(DatasetImportBatch)
        .where(DatasetImportBatch.id == rows.batch_id)
        .values(review_basis="Other.")
    ),
    "change an item": lambda rows: (
        update(DatasetItem).where(DatasetItem.id == rows.item_id).values(public_payload={})
    ),
    "change a private row": lambda rows: (
        update(DatasetItemPrivate)
        .where(DatasetItemPrivate.dataset_item_id == rows.item_id)
        .values(hidden_answer=None)
    ),
    "delete a private row": lambda rows: delete(DatasetItemPrivate).where(
        DatasetItemPrivate.dataset_item_id == rows.item_id
    ),
    "delete an item": lambda rows: delete(DatasetItem).where(DatasetItem.id == rows.bare_item_id),
    "delete the version": lambda rows: delete(DatasetVersion).where(
        DatasetVersion.id == rows.version_id
    ),
}


async def _write(engine: AsyncEngine, statement: Executable) -> None:
    async with engine.begin() as conn:
        await conn.execute(statement)


@pytest.mark.parametrize("name", WRITES)
async def test_a_write_waits_for_the_sealing_and_is_refused(
    dataset_engine: AsyncEngine, name: str
) -> None:
    """[05-03-S37] (PostgreSQL, 寫入和定版同時發生) the later write sees the sealed state."""
    rows = await write_version(dataset_engine, await write_user(dataset_engine, "race@a.test"))
    async with dataset_engine.connect() as sealing:
        await seal(sealing, rows.version_id)
        write = asyncio.create_task(_write(dataset_engine, WRITES[name](rows)))
        await until_one_waits(dataset_engine)
        await sealing.commit()
        after_sealing = await read_rows(dataset_engine)

    with pytest.raises(IntegrityError, match="sealed dataset version never changes"):
        await write

    assert await read_rows(dataset_engine) == after_sealing


async def test_a_write_goes_on_when_the_sealing_is_rolled_back(
    dataset_engine: AsyncEngine,
) -> None:
    rows = await write_version(dataset_engine, await write_user(dataset_engine, "race@b.test"))
    async with dataset_engine.connect() as sealing:
        await seal(sealing, rows.version_id)
        write = asyncio.create_task(_write(dataset_engine, WRITES["add an item"](rows)))
        await until_one_waits(dataset_engine)
        await sealing.rollback()

    await write

    async with dataset_engine.connect() as conn:
        assert await conn.scalar(select(func.count()).select_from(DatasetItem)) == 3


async def test_the_sealing_waits_for_a_write_and_then_sees_it(
    dataset_engine: AsyncEngine,
) -> None:
    """The other order: what sealing counts after its first ``UPDATE`` is the final content."""
    rows = await write_version(dataset_engine, await write_user(dataset_engine, "race@c.test"))

    async def seal_and_count() -> int | None:
        async with dataset_engine.begin() as conn:
            await seal(conn, rows.version_id)
            return await conn.scalar(select(func.count()).select_from(DatasetItem))

    async with dataset_engine.connect() as writing:
        await writing.execute(WRITES["add an item"](rows))
        sealing = asyncio.create_task(seal_and_count())
        await until_one_waits(dataset_engine)
        await writing.commit()

    assert await sealing == 3
