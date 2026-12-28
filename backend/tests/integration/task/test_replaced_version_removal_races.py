"""Deletions, changes of the files and publications at the same time (#1295).

Spec dataset-version "刪除同時發生時只成立一次" and "留下的版本還在用的檔案不刪". One of the two
stands inside its transaction while the other one starts. On SQLite the second waits for the file,
on PostgreSQL for the row of the dataset, or not at all.
"""

import asyncio
from collections.abc import AsyncIterator, Coroutine
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.conftest import TEST_DATABASE_URL
from tests.factories.datasets import SourceFile, source_file, stored_items
from tests.support.browser import Browser
from tests.support.dataset_change import create_draft, dataset_files
from tests.support.publications import ReadyTask, add_team, published, stored_runs
from tests.support.search_texts import prepare_search_texts
from tests.support.task_list import sign_in
from tests.support.task_lock import until_one_waits
from tests.support.version_removal import (
    Removals,
    below,
    deletions,
    removals,
    stopped,
    versions_of,
)
from tests.support.write_points import paused_write

pytestmark = pytest.mark.integration


@pytest.fixture
async def leader(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Browser:
    return await sign_in(audit_client, audit_db, "leader@example.com")


@pytest.fixture
async def workers(
    audit_db: AsyncSession, tmp_path: Path
) -> AsyncIterator[tuple[Removals, Removals]]:
    with removals(tmp_path) as one, removals(tmp_path) as other:
        yield one, other


def _named(name: str, rows: int = 2) -> SourceFile:
    records = [{"text": f"{name} {row}"} for row in range(1, rows + 1)]
    return replace(source_file(records, public=["text"]), name=name)


async def _saved(sent: Coroutine[Any, Any, httpx.Response]) -> None:
    response = await sent
    assert response.status_code == 200, response.text


async def _started[T](
    engine: AsyncEngine, work: Coroutine[Any, Any, T], *, waits: bool = True
) -> asyncio.Task[T]:
    """Start the second one and give it the time to come to where it has to wait."""
    running = asyncio.create_task(work)
    if waits and TEST_DATABASE_URL is not None:
        await until_one_waits(engine)
    else:
        await asyncio.sleep(0.3)
    return running


async def test_two_deletions_at_once_are_one(
    leader: Browser,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    workers: tuple[Removals, Removals],
) -> None:
    """Scenario: 同時刪除兩次."""
    draft = await create_draft(leader, [_named("one.json")])
    await _saved(draft.replace([], [_named("two.json")]))
    [first, _] = await versions_of(audit_db, draft.id)

    with stopped(workers[0].engine, "DELETE FROM dataset_item_private") as stop:
        one = asyncio.create_task(workers[0].remove(first.id))
        await stop.reached()
        other = await _started(migrated_engine, workers[1].remove(first.id))
        stop.go_on.set()
        outcomes = [await one, await other]

    assert [(each.result, each.files) for each in outcomes] == [("deleted", 1), ("kept", 0)]
    assert len(await deletions(audit_db, first.id)) == 1
    assert (await below(audit_db, first.id)).is_empty


@pytest.mark.parametrize("deletion_first", [True, False])
async def test_a_file_that_is_kept_again_is_neither_lost_nor_forgotten(
    leader: Browser,
    app: FastAPI,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    workers: tuple[Removals, Removals],
    tmp_path: Path,
    deletion_first: bool,
) -> None:
    """Scenario: 連續換檔時共用的檔案不會多刪或漏刪."""
    a, b, c = _named("a.json", 3), _named("b.json"), _named("c.json")
    draft = await create_draft(leader, [a, b])
    await _saved(draft.replace([1], [c]))
    [first, second] = await versions_of(audit_db, draft.id)
    again = await draft.request([1])

    if deletion_first:
        with stopped(workers[0].engine, "DELETE FROM dataset_item_private") as stop:
            deleting = asyncio.create_task(workers[0].remove(first.id))
            await stop.reached()
            changing = await _started(migrated_engine, draft.send(*again))
            stop.go_on.set()
            outcome = await deleting
            await _saved(_result(changing))
    else:
        async with paused_write(
            app.state.engine.sync_engine, "INSERT INTO dataset_import_batch"
        ) as paused:
            change = asyncio.create_task(draft.send(*again))
            await paused.reached.wait()
            deletion = await _started(migrated_engine, workers[0].remove(first.id))
            paused.go_on.set()
            await _saved(_result(change))
            outcome = await deletion

    assert outcome.result == "deleted"
    assert (await workers[0].remove(second.id)).result == "deleted"
    third = (await versions_of(audit_db, draft.id))[2]
    assert third.state == "sealed"
    texts = [item.public["text"] for item in await stored_items(audit_db, third.id)]
    assert texts == ["a.json 1", "a.json 2", "a.json 3"]
    left = {path.read_bytes() for path in dataset_files(tmp_path / "uploads")}
    assert left == {a.content}


async def _result(task: asyncio.Task[httpx.Response]) -> httpx.Response:
    return await task


@pytest.mark.parametrize("deletion_first", [True, False])
async def test_a_publication_meanwhile_uses_the_new_version(
    leader: Browser,
    app: FastAPI,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    workers: tuple[Removals, Removals],
    deletion_first: bool,
) -> None:
    """Scenario: 刪除與發布同時."""
    draft = await create_draft(leader, [_named("one.json", 4)])
    await _saved(draft.replace([], [_named("two.json", 4)]))
    [first, second] = await versions_of(audit_db, draft.id)
    await prepare_search_texts(audit_db, draft.id)
    team, roster = await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    publication = published(ReadyTask(draft.id, leader, team, roster))

    if deletion_first:
        with stopped(workers[0].engine, "DELETE FROM dataset_item_private") as stop:
            deleting = asyncio.create_task(workers[0].remove(first.id))
            await stop.reached()
            publishing = await _started(migrated_engine, publication, waits=False)
            stop.go_on.set()
            outcome = await deleting
            await publishing
    else:
        async with paused_write(
            app.state.engine.sync_engine, "INSERT INTO task_run_cycle"
        ) as paused:
            publishing = asyncio.create_task(publication)
            await paused.reached.wait()
            deletion = await _started(migrated_engine, workers[0].remove(first.id), waits=False)
            paused.go_on.set()
            await publishing
            outcome = await deletion

    assert outcome.result == "deleted"
    [run] = await stored_runs(audit_db, draft.id)
    items = {item.item_id for item in await stored_items(audit_db, second.id)}
    assert run.items
    assert set(run.items) <= items
    assert [each.state for each in await versions_of(audit_db, draft.id)] == [
        "content_deleted",
        "sealed",
    ]
