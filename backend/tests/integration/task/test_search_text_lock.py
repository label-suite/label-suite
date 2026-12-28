"""Preparing texts and publishing at the same time, one waiting for the other (#1338).

PostgreSQL only: one transaction stays open while the other asks for the same task. SQLite has
one write lock for the whole file, so there neither can write between two steps of the other.
"""

import asyncio

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.task.service.search_texts import SearchTextSource, SearchTextWriter
from tests.conftest import TEST_DATABASE_URL
from tests.factories.datasets import SourceFile, source_file
from tests.support.bound_dataset import bind_dataset
from tests.support.pause import WAIT_SECONDS, Pause
from tests.support.publications import ReadyTask, add_ready_task, send_publication
from tests.support.search_texts import prepare_search_texts, source_of, stored_texts
from tests.support.task_list import stored_task
from tests.support.task_lock import until_one_waits

pytestmark = [
    pytest.mark.integration,
    pytest.mark.postgres,
    pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"),
]

CHECKED = "INSERT INTO task_run_cycle"
"""The first row of a publication, right after it has seen that every text is there."""


def _file(word: str) -> SourceFile:
    return source_file([{"id": f"{word} {n}"} for n in range(100)], public=["id"])


async def _replaced(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[ReadyTask, SearchTextSource, SearchTextSource]:
    """Return a task whose file was replaced by the program before this one.

    The settings version stayed and has the texts of the first file. Also returns what to
    prepare from before and from after the replacement.
    """
    task = await add_ready_task(client, db, files=[_file("early")])
    row = await stored_task(db, task.id)
    assert row.dataset_version_id is not None
    before = await source_of(db, row.current_config_version_id, row.dataset_version_id)
    later = await bind_dataset(db, task.id, files=[_file("late")], prepared=False)
    after = await source_of(db, row.current_config_version_id, later.version_id)
    await db.commit()
    return task, before, after


async def _assert_only_the_later(db: AsyncSession, after: SearchTextSource) -> None:
    texts = await stored_texts(db, after.config_version_id)
    assert len(texts) == 100
    assert all(text.startswith("late") for text, _, _ in texts.values())


async def test_filling_from_old_data_leaves_what_a_publication_has_checked(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
) -> None:
    """The publication is first: whoever fills waits, and then sees that the file is another."""
    task, before, after = await _replaced(audit_client, audit_db)
    await prepare_search_texts(audit_db, task.id)
    sessions = async_sessionmaker(migrated_engine, expire_on_commit=False)

    async def fill() -> int:
        async with sessions() as db:
            return await SearchTextWriter(db).fill(before)

    with Pause(app.state.engine.sync_engine, CHECKED) as pause:
        publishing = asyncio.create_task(send_publication(task.leader, task.id))
        async with asyncio.timeout(WAIT_SECONDS):
            await pause.reached.wait()
        filling = asyncio.create_task(fill())
        try:
            await until_one_waits(migrated_engine)
        finally:
            pause.go_on.set()
        response = await publishing

    assert response.status_code == 201, response.text
    assert await filling == 0
    await _assert_only_the_later(audit_db, after)


async def test_a_publication_waits_for_old_texts_to_go(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
) -> None:
    """Whoever fills is first: the publication looks at the texts only after they are gone."""
    task, _, after = await _replaced(audit_client, audit_db)
    sessions = async_sessionmaker(migrated_engine, expire_on_commit=False)

    async def fill() -> int:
        async with sessions() as db:
            return await SearchTextWriter(db).fill(after)

    with Pause(migrated_engine.sync_engine, "DELETE FROM task_item_search_text") as pause:
        filling = asyncio.create_task(fill())
        async with asyncio.timeout(WAIT_SECONDS):
            await pause.reached.wait()
        publishing = asyncio.create_task(send_publication(task.leader, task.id))
        try:
            await until_one_waits(migrated_engine)
        finally:
            pause.go_on.set()
        response = await publishing

    assert response.status_code == 201, response.text
    await filling
    await _assert_only_the_later(audit_db, after)


async def test_filling_from_old_data_deletes_nothing_of_the_new(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The later file is prepared and not published yet; its texts stay."""
    task, before, after = await _replaced(audit_client, audit_db)
    await prepare_search_texts(audit_db, task.id)

    assert await SearchTextWriter(audit_db).fill(before) == 0

    await _assert_only_the_later(audit_db, after)
