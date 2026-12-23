"""A change of the source files while something else changes the task.

Spec task-dataset-replacement "同時做只有一個成立"; system-design §同時發生時. Two connections
really overlap: ``paused_write`` stops the first request inside its transaction, and the second
is only let go once ``start_waiting`` has seen it at the task's lock. A change that arrives
while the files are still being sent runs between two pieces of the body.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable, Coroutine
from dataclasses import replace
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskMembership
from tests.factories.datasets import SourceFile, stored_items
from tests.support.agreement import sampling_body
from tests.support.browser import Browser
from tests.support.dataset_change import (
    Draft,
    Parts,
    create_draft,
    dataset_files,
    state_of,
    versions_of,
)
from tests.support.profile import assert_error
from tests.support.publications import add_team, send_publication, stored_runs
from tests.support.task_create_dataset import plain_file
from tests.support.task_list import Role, list_tasks, set_task_cell, sign_in, stored_task
from tests.support.task_lock import WAIT_SECONDS, start_waiting, touch
from tests.support.task_settings import sampling_path, send, set_status
from tests.support.write_points import paused_write

pytestmark = pytest.mark.integration

COPYING = "INSERT INTO dataset_import_batch"


@pytest.fixture
async def draft(audit_client: httpx.AsyncClient, audit_db: AsyncSession) -> Draft:
    """A draft of 5 records that can be published."""
    leader = await sign_in(audit_client, audit_db, "leader@example.com")
    draft = await create_draft(leader, [plain_file(5)], samplingValue=2)
    await add_team(audit_db, draft.id, annotators=2, reviewers=1, arbiters=1)
    return draft


async def _overlapped(
    engine: AsyncEngine,
    app: FastAPI,
    stop_at: str,
    first: Coroutine[Any, Any, httpx.Response],
    second: Coroutine[Any, Any, httpx.Response],
) -> tuple[httpx.Response, httpx.Response]:
    """Run ``second`` while ``first`` stands at a write with the task locked."""
    async with paused_write(app.state.engine.sync_engine, stop_at) as paused:
        leading = asyncio.create_task(first)
        try:
            await asyncio.wait_for(paused.reached.wait(), WAIT_SECONDS)
            following = await start_waiting(engine, second)
        finally:
            paused.go_on.set()
            await asyncio.wait({leading}, timeout=WAIT_SECONDS)
        return await leading, await following


def _marked(letter: str, rows: int) -> SourceFile:
    records = [{"text": f"{letter}{row}"} for row in range(rows)]
    return replace(plain_file(rows), content=str(records).replace("'", '"').encode())


@pytest.mark.parametrize("order", ["owner-first", "other-first"])
async def test_of_two_changes_at_once_one_wins(
    draft: Draft,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    app: FastAPI,
    tmp_path: Path,
    order: str,
) -> None:
    """Scenario: 兩個人同時換檔."""
    other = await sign_in(
        audit_client, audit_db, "second@example.com", Role(draft.id, "project_leader")
    )
    revision, mine = await draft.request([1], [_marked("a", 3)])
    _, theirs = await draft.request([], [_marked("b", 7)])
    sides: list[tuple[Parts, Browser, str, int]] = [
        (mine, draft.leader, "a", 8),
        (theirs, other, "b", 7),
    ]
    winner, loser = sides if order == "owner-first" else sides[::-1]
    stored = len(dataset_files(tmp_path / "uploads"))

    won, lost = await _overlapped(
        migrated_engine,
        app,
        COPYING,
        draft.send(revision, winner[0], browser=winner[1]),
        draft.send(revision, loser[0], browser=loser[1]),
    )

    assert won.status_code == 200, won.text
    assert_error(lost, 409, "TASK_SETTINGS_CONFLICT")
    versions = await versions_of(audit_db, draft.id)
    assert [(v.version_no, v.state) for v in versions] == [(1, "sealed"), (2, "sealed")]
    items = await stored_items(audit_db, versions[1].id)
    assert (len(items), items[-1].public["text"][0]) == (winner[3], winner[2])
    assert len(dataset_files(tmp_path / "uploads")) == stored + 1
    # The other one's next try is out of date before a byte of the files is read.
    assert_error(await draft.send(revision, loser[0]), 409, "TASK_SETTINGS_CONFLICT")


async def test_another_section_saved_during_a_change(
    draft: Draft, migrated_engine: AsyncEngine, app: FastAPI
) -> None:
    revision, parts = await draft.request([1], [plain_file(3)])
    sampling = sampling_body(await draft.detail(), samplingValue=3)

    changed, refused = await _overlapped(
        migrated_engine,
        app,
        COPYING,
        draft.send(revision, parts),
        send(draft.leader, "PUT", sampling_path(draft.id), sampling),
    )

    assert changed.status_code == 200, changed.text
    assert_error(refused, 409, "TASK_SETTINGS_CONFLICT")
    assert await draft.detail() == changed.json()["data"]


async def test_a_publication_that_comes_first(
    draft: Draft,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    app: FastAPI,
    tmp_path: Path,
) -> None:
    """Scenario: 換檔與發布同時 (the publication first)."""
    revision, parts = await draft.request([], [plain_file(9)])
    stored = dataset_files(tmp_path / "uploads")

    publication, refused = await _overlapped(
        migrated_engine,
        app,
        "INSERT INTO task_run_cycle",
        send_publication(draft.leader, draft.id),
        draft.send(revision, parts),
    )

    assert publication.status_code == 201, publication.text
    assert_error(refused, 409, "TASK_NOT_DRAFT")
    await _one_version_everywhere(draft, audit_db, 1)
    assert dataset_files(tmp_path / "uploads") == stored


async def test_a_change_that_comes_before_the_publication(
    draft: Draft, audit_db: AsyncSession, migrated_engine: AsyncEngine, app: FastAPI
) -> None:
    """Scenario: 換檔與發布同時 (the change first)."""
    revision, parts = await draft.request([], [plain_file(9)])

    changed, publication = await _overlapped(
        migrated_engine,
        app,
        COPYING,
        draft.send(revision, parts),
        send_publication(draft.leader, draft.id),
    )

    assert changed.status_code == 200, changed.text
    assert publication.status_code == 201, publication.text
    await _one_version_everywhere(draft, audit_db, 2)


async def _one_version_everywhere(draft: Draft, db: AsyncSession, number: int) -> None:
    """Assert that the task and its only run use the version with this number."""
    versions = await versions_of(db, draft.id)
    assert [v.version_no for v in versions] == list(range(1, number + 1))
    assert (await stored_task(db, draft.id)).dataset_version_id == versions[-1].id
    [run] = await stored_runs(db, draft.id)
    assert set(run.items) <= {item.item_id for item in await stored_items(db, versions[-1].id)}


async def test_reading_does_not_wait_for_a_change(draft: Draft, app: FastAPI) -> None:
    """The write lock of SQLite is for writers only; the pages of a task still load."""
    revision, parts = await draft.request([1], [plain_file(3)])

    async with paused_write(app.state.engine.sync_engine, COPYING) as paused:
        changing = asyncio.create_task(draft.send(revision, parts))
        await asyncio.wait_for(paused.reached.wait(), WAIT_SECONDS)
        async with asyncio.timeout(WAIT_SECONDS):
            tasks = await list_tasks(draft.leader)
            dataset = await draft.dataset()
        assert not changing.done()

    assert tasks.status_code == 200
    assert (dataset["versionNo"], dataset["itemCount"]) == (1, 5)
    assert (await changing).status_code == 200


# --- while the files are still arriving -----------------------------------------------


type Change = Callable[[], Awaitable[object]]


async def _changed_halfway(draft: Draft, revision: str, parts: Parts, change: Change) -> Any:
    """Send the ``payload``, run ``change``, then send the files."""
    body = httpx.Request("PUT", "http://testserver", files=parts, headers={})
    content_type = body.headers["Content-Type"]
    whole = body.read()
    middle = whole.index(b'name="datasetFiles"')

    async def pieces() -> AsyncIterator[bytes]:
        yield whole[:middle]
        await change()
        yield whole[middle:]

    return await draft.stream(revision, content_type, pieces())


@pytest.mark.parametrize(
    ("what", "status", "code"),
    [
        ("cell", 403, "PERMISSION_DENIED"),
        ("removed", 404, "NOT_FOUND"),
        ("demoted", 403, "PERMISSION_DENIED"),
        ("published", 409, "TASK_NOT_DRAFT"),
        ("saved", 409, "TASK_SETTINGS_CONFLICT"),
    ],
)
async def test_what_changes_while_the_files_arrive(
    draft: Draft,
    audit_db: AsyncSession,
    matrix_db: AsyncEngine,
    tmp_path: Path,
    what: str,
    status: int,
    code: str,
) -> None:
    """Scenario: 上傳到一半權限改變."""
    root = tmp_path / "uploads"
    revision, parts = await draft.request([1], [plain_file(3)])
    sampling = sampling_body(await draft.detail(), samplingValue=3)
    member = update(TaskMembership).where(
        TaskMembership.task_id == draft.id, TaskMembership.task_role == "project_leader"
    )
    before: list[dict[str, Any]] = []

    async def change() -> None:
        if what == "cell":
            await set_task_cell(matrix_db, "project_leader", "dataset.ingestion.create", False)
        elif what == "published":
            await set_status(audit_db, draft.id, "dry_run_in_progress")
        elif what == "saved":
            saved = await send(draft.leader, "PUT", sampling_path(draft.id), sampling)
            assert saved.status_code == 200, saved.text
        else:
            lost = {"membership_status": "removed"} if what == "removed" else {}
            await audit_db.execute(member.values(**(lost or {"task_role": "annotator"})))
            # Every change of the members moves the task's time, and with it the revision.
            await audit_db.execute(touch(draft.id))
            await audit_db.commit()
        before.append(await state_of(audit_db, draft.id, root))

    response = await _changed_halfway(draft, revision, parts, change)

    assert_error(response, status, code)
    assert await state_of(audit_db, draft.id, root) == before[0]
