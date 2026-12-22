"""Publishing while something else changes the task (trial-rounds system-design §並行; spec
task-publication "任務已經變動時不發布", "重送得到原本的結果", "只有專案負責人能發布").

Two connections really overlap. ``PausingSource`` stops the first publication right after it
has locked the task, and ``held_task`` keeps another transaction's change of the task open; in both
cases the second request is only released once it waits. On PostgreSQL that wait is seen in
``pg_stat_activity`` (a row lock); SQLite has one write lock for the whole file and no way to
look at who waits, so the test gives the second request time to reach it.
"""

import asyncio
import uuid
from collections import Counter
from collections.abc import Callable, Sequence
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import event, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import Task, TaskMembership
from tests.support.agreement import sampling_body
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.publications import (
    NOTHING,
    add_ready_task,
    add_team,
    left_behind,
    send_publication,
    status_records,
    stored_runs,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in, stored_task
from tests.support.task_lock import WAIT_SECONDS, held_task, touch, until_one_waits
from tests.support.task_members import status_path
from tests.support.task_settings import create_task, read_detail, sampling_path, send

pytestmark = pytest.mark.integration

Serve = Callable[[DatasetItemSource], None]


class PausingSource(ScriptedDatasetSource):
    """Stops the first publication inside its transaction, with the task locked."""

    def __init__(self, items: Sequence[uuid.UUID]) -> None:
        super().__init__(items)
        self.reached = asyncio.Event()
        self.go_on = asyncio.Event()

    async def item_ids(
        self, db: AsyncSession, task_id: uuid.UUID, version_id: uuid.UUID
    ) -> Sequence[uuid.UUID]:
        """Report that the lock is held and wait to be released, the first time only."""
        if not self.reached.is_set():
            self.reached.set()
            await self.go_on.wait()
        return await super().item_ids(db, task_id, version_id)


@pytest.fixture
def source(serve_source: Serve) -> PausingSource:
    """Serve 100 items through a source that stops the first publication."""
    pausing = PausingSource(item_ids(100))
    serve_source(pausing)
    return pausing


async def _second_during_first(
    engine: AsyncEngine,
    source: PausingSource,
    first: Any,
    second: Any,
) -> tuple[httpx.Response, httpx.Response]:
    """Run ``second`` while ``first`` holds the lock; return both responses."""
    leading = asyncio.create_task(first)
    try:
        await asyncio.wait_for(source.reached.wait(), WAIT_SECONDS)
        following = asyncio.create_task(second)
        await until_one_waits(engine)
        assert not following.done()
    finally:
        # A failed wait must not leave the first request holding the lock.
        source.go_on.set()
    return await leading, await following


async def test_of_two_leaders_who_publish_at_once_one_wins(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """Scenario: 兩位負責人同時發布."""
    task = await add_ready_task(audit_client, audit_db)
    other = await sign_in(
        audit_client, audit_db, "second@example.com", Role(task.id, "project_leader")
    )

    won, lost = await _second_during_first(
        migrated_engine,
        source,
        send_publication(task.leader, task.id),
        send_publication(other, task.id),
    )

    assert won.status_code == 201, won.text
    assert_status(lost, 409, "TASK_PUBLICATION_STATE_CHANGED")
    (run,) = await stored_runs(audit_db, task.id)
    assert (run.cycle.cycle_no, run.round.round_no if run.round else None) == (1, 1)
    assert len(await status_records(audit_db, task.id)) == 1


async def test_a_request_delivered_twice_publishes_once(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """Scenario: 同一個請求同時送達兩次."""
    task = await add_ready_task(audit_client, audit_db)
    key = uuid.uuid4()

    first, second = await _second_during_first(
        migrated_engine,
        source,
        send_publication(task.leader, task.id, key=key),
        send_publication(task.leader, task.id, key=key),
    )

    assert (first.status_code, second.status_code) == (201, 200), second.text
    assert first.json()["data"] == second.json()["data"]
    assert len(await stored_runs(audit_db, task.id)) == 1
    assert len(await status_records(audit_db, task.id)) == 1


async def test_many_unordered_publications_leave_one_round(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: PausingSource
) -> None:
    """No request is held back here: whichever gets the lock first publishes."""
    source.reached.set()
    task = await add_ready_task(audit_client, audit_db)
    keys = [uuid.uuid4() for _ in range(3)]

    responses = await asyncio.gather(
        *(send_publication(task.leader, task.id, key=key) for key in keys for _ in range(2))
    )

    assert Counter(r.status_code for r in responses) == {201: 1, 200: 1, 409: 4}
    assert {r.json()["code"] for r in responses if r.status_code == 409} == {
        "TASK_PUBLICATION_STATE_CHANGED"
    }
    (run,) = await stored_runs(audit_db, task.id)
    assert len(run.items) == 20
    assert Counter(run.assignees) == dict.fromkeys(task.annotators, 20)
    assert len(await status_records(audit_db, task.id)) == 1


async def test_an_annotator_disabled_first_gets_no_work(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """Scenario: 停用標記員和發布同時發生 (the disabling comes first)."""
    source.reached.set()
    short = await add_ready_task(audit_client, audit_db, annotators=3)
    enough = await add_ready_task(audit_client, audit_db, annotators=4)

    responses = []
    for task in (short, enough):
        disabling = (
            update(TaskMembership)
            .where(TaskMembership.id == task.annotators[0])
            .values(membership_status="disabled")
        )
        async with held_task(migrated_engine, touch(task.id), disabling):
            publishing = asyncio.create_task(send_publication(task.leader, task.id))
            await until_one_waits(migrated_engine)
            assert not publishing.done()
        responses.append(await publishing)

    errors = assert_status(responses[0], 400, "TASK_PUBLICATION_INVALID")["errors"]
    assert [error["code"] for error in errors] == ["annotators_short"]
    assert await stored_runs(audit_db, short.id) == []
    assert responses[1].status_code == 201, responses[1].text
    (run,) = await stored_runs(audit_db, enough.id)
    assert set(run.assignees) == set(enough.annotators[1:])


async def test_an_annotator_disabled_after_the_publication_gives_the_work_back(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """Scenario: 停用標記員和發布同時發生 (the publication comes first)."""
    task = await add_ready_task(audit_client, audit_db)
    path = status_path(task.id, task.annotators[0])

    publication, disabling = await _second_during_first(
        migrated_engine,
        source,
        send_publication(task.leader, task.id),
        send(task.leader, "PUT", path, {"status": "disabled"}),
    )

    assert publication.status_code == 201, publication.text
    assert disabling.status_code == 200, disabling.text
    (run,) = await stored_runs(audit_db, task.id)
    counts = Counter(run.assignees)
    assert counts == {None: 20, task.annotators[1]: 20, task.annotators[2]: 20}


async def test_a_sampling_save_that_comes_first_is_the_one_published(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """Scenario: 儲存抽樣設定和發布同時發生 (the save comes first)."""
    source.reached.set()
    task = await add_ready_task(audit_client, audit_db)

    async with held_task(migrated_engine, touch(task.id, sampling_value=30)):
        publishing = asyncio.create_task(send_publication(task.leader, task.id))
        await until_one_waits(migrated_engine)
        assert not publishing.done()
    response = await publishing

    assert response.status_code == 201, response.text
    assert response.json()["data"]["itemCount"] == 30


async def test_a_sampling_save_that_comes_second_is_refused(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """Scenario: 儲存抽樣設定和發布同時發生 (the publication comes first)."""
    leader, task_id = await create_task(audit_client, audit_db)
    await add_team(audit_db, task_id, annotators=2, reviewers=1, arbiters=1)
    body = sampling_body(await read_detail(leader, task_id), samplingValue=30)

    publication, save = await _second_during_first(
        migrated_engine,
        source,
        send_publication(leader, task_id),
        send(leader, "PUT", sampling_path(task_id), body),
    )

    assert publication.status_code == 201, publication.text
    assert publication.json()["data"]["itemCount"] == 12
    assert_status(save, 409, "TASK_NOT_DRAFT")
    assert (await stored_task(audit_db, task_id)).sampling_value == 12


async def test_a_leader_removed_while_the_publication_waits_publishes_nothing(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """Scenario: 發布途中失去專案負責人角色."""
    source.reached.set()
    task = await add_ready_task(audit_client, audit_db)
    before = (await stored_task(audit_db, task.id)).status
    leaving = (
        update(TaskMembership)
        .where(TaskMembership.task_id == task.id, TaskMembership.task_role == "project_leader")
        .values(membership_status="removed")
    )

    async with held_task(migrated_engine, touch(task.id), leaving):
        publishing = asyncio.create_task(send_publication(task.leader, task.id))
        await until_one_waits(migrated_engine)
        assert not publishing.done()
    response = await publishing

    assert_status(response, 404, "NOT_FOUND")
    assert await left_behind(audit_db) == NOTHING
    assert (await stored_task(audit_db, task.id)).status == before == "draft"
    assert await status_records(audit_db, task.id) == []


async def test_a_lock_that_never_comes_is_a_conflict(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    source: PausingSource,
) -> None:
    """The databases' own "gave up waiting" is the ``409`` that asks to reload."""
    source.reached.set()
    task = await add_ready_task(audit_client, audit_db)
    engine = app.state.engine.sync_engine
    patience = (
        "PRAGMA busy_timeout = 300"
        if engine.dialect.name == "sqlite"
        else "SET LOCAL lock_timeout = '300ms'"
    )

    def impatient(conn: Any) -> None:
        conn.exec_driver_sql(patience)

    event.listen(engine, "begin", impatient)
    try:
        async with held_task(migrated_engine, touch(task.id)):
            response = await asyncio.wait_for(send_publication(task.leader, task.id), 4)
    finally:
        event.remove(engine, "begin", impatient)

    assert_status(response, 409, "TASK_PUBLICATION_STATE_CHANGED")
    assert await left_behind(audit_db) == NOTHING
    assert await audit_db.scalar(select(Task.status).where(Task.id == task.id)) == "draft"
