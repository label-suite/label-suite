"""The overview is one reading (api-contract §getTaskOverview "和其餘欄位同一次讀出").

A publication, the last closing action of a round or going back to draft is sent while the
overview has read some of its rows and not the others. The answer must be the task from before
it, whole, never a draft that already has a round. PostgreSQL lets the change commit meanwhile;
SQLite lets it do everything but the commit, which waits the moment the reading takes. Neither
refuses it.
"""

import asyncio
from collections.abc import Callable, Coroutine, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.util import await_only

from app.modules.task.dataset_items import DatasetItemSource
from tests.conftest import make_test_database_settings
from tests.support.browser import Browser
from tests.support.closing import Closer, add_running_task
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.iaa import worker_app
from tests.support.lifecycle import closure, send_closure
from tests.support.mail import PublishSpy
from tests.support.publications import (
    FIRST_ROUND,
    ReadyTask,
    add_ready_task,
    end_round,
    next_round,
    overview_path,
    published,
    send_publication,
)

pytestmark = pytest.mark.integration

WAIT_SECONDS = 10.0


async def _read(browser: Browser, task: ReadyTask) -> dict[str, Any]:
    response = await browser.request("GET", overview_path(task.id))
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


BEFORE = {
    "current_cycle": "FROM task_run_cycle",
    "slots": "slot_state",
    "rounds": "task_trial_iaa_result",
}
"""What only the statement of each read holds: the current cycle, the work left, every round."""


class Pause:
    """Stops the first statement that holds ``text``, before the driver gets it.

    The statement event runs where the driver's own calls are awaited, so it can wait
    without stopping the event loop: everything else goes on, on other connections.
    """

    def __init__(self, engine: Engine, text: str) -> None:
        self.reached, self.go_on = asyncio.Event(), asyncio.Event()
        self._engine, self._text = engine, text

    def _before(self, _conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if self._text in " ".join(statement.split()) and not self.reached.is_set():
            self.reached.set()
            await_only(self.go_on.wait())

    def __enter__(self) -> "Pause":
        event.listen(self._engine, "before_cursor_execute", self._before)
        return self

    def __exit__(self, *_: object) -> None:
        event.remove(self._engine, "before_cursor_execute", self._before)


@contextmanager
def _change_commit(engine: Engine) -> Iterator[asyncio.Event]:
    """Yield an event set once a transaction that wrote a status record asks to commit."""
    loop, committing = asyncio.get_running_loop(), asyncio.Event()
    wrote: set[int] = set()

    def written(conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("INSERT INTO audit_events"):
            wrote.add(id(conn))

    def commits(conn: Any) -> None:
        if id(conn) in wrote:
            loop.call_soon_threadsafe(committing.set)

    event.listen(engine, "before_cursor_execute", written)
    event.listen(engine, "commit", commits)
    try:
        yield committing
    finally:
        event.remove(engine, "before_cursor_execute", written)
        event.remove(engine, "commit", commits)


async def _prepared(
    client: httpx.AsyncClient, db: AsyncSession, step: str
) -> tuple[ReadyTask, dict[str, Any]]:
    """Return a task and the body that publishes its next round."""
    task = await add_ready_task(client, db)
    if step == "R1":
        return task, dict(FIRST_ROUND)
    await published(task)
    await end_round(db, task.id)
    return task, next_round(1)


async def _change_during[T](
    engine: Engine,
    before: str,
    reading: Coroutine[Any, Any, Any],
    change: Callable[[], Coroutine[Any, Any, T]],
) -> tuple[Any, T]:
    """Do ``change`` while ``reading`` stands before the read ``before``.

    PostgreSQL must commit the change meanwhile, SQLite must let it wait to commit.
    Both listeners stay until everything has ended: the paused statement is still being
    handed to them, so none may be added or removed before it goes on.

    Returns:
        What was read, and what the change answered.
    """
    lite = engine.dialect.name == "sqlite"
    with _change_commit(engine) as committing, Pause(engine, BEFORE[before]) as pause:
        started = asyncio.create_task(reading)
        try:
            await asyncio.wait_for(pause.reached.wait(), WAIT_SECONDS)
            changing = asyncio.create_task(change())
            await asyncio.wait_for(committing.wait(), WAIT_SECONDS)
            await asyncio.wait({changing}, timeout=1.0 if lite else WAIT_SECONDS)
            committed_meanwhile = changing.done()
        finally:
            pause.go_on.set()
            await asyncio.wait({started}, timeout=WAIT_SECONDS)
        answer = await changing

    assert committed_meanwhile is not lite
    return await started, answer


async def _publish_during(
    engine: Engine, before: str, reading: Coroutine[Any, Any, Any], task: ReadyTask, body: object
) -> tuple[Any, dict[str, Any]]:
    """Publish while ``reading`` stands before ``before``; return what was read and ``data``."""
    read, response = await _change_during(
        engine, before, reading, lambda: send_publication(task.leader, task.id, body)
    )
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return read, data


@pytest.mark.parametrize("step", ["R1", "R2"])
@pytest.mark.parametrize("before", ["current_cycle", "rounds"])
async def test_a_publication_during_the_reading_is_not_half_seen(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
    before: str,
    step: str,
) -> None:
    """The publication arrives after the task was read and before ``before`` is."""
    serve_source(ScriptedDatasetSource(item_ids(100)))
    task, body = await _prepared(audit_client, audit_db, step)
    expected = await _read(task.leader, task)
    engine: Engine = app.state.engine.sync_engine

    read, data = await _publish_during(engine, before, _read(task.leader, task), task, body)

    assert read == expected
    after = await _read(task.leader, task)
    assert after["status"] == "dry_run_in_progress"
    assert after["currentRoundNo"] == data["roundNo"]
    assert len(after["rounds"]) == len(expected["rounds"]) + 1


@pytest.mark.parametrize("before", ["current_cycle", "slots", "rounds"])
async def test_a_round_that_ends_during_the_reading_is_not_half_seen(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    before: str,
) -> None:
    """The work left, the status and the round are all from before the last closing action."""
    PublishSpy().install(monkeypatch)
    task = await add_running_task(audit_client, audit_db, unassigned=1)
    expected = await _read(task.ready.leader, task.ready)

    with worker_app(make_test_database_settings(tmp_path)) as celery_app:
        closer = await Closer.of(app.state.engine, celery_app, task)
        read, _ = await _change_during(
            app.state.engine.sync_engine,
            before,
            _read(task.ready.leader, task.ready),
            lambda: closer.exclude(0),
        )

    assert read == expected
    assert read["progress"]["conditions"][0] == {"key": "assignedWork", "met": False, "actual": 1}
    after = await _read(task.ready.leader, task.ready)
    assert (after["status"], after["progress"]) == ("waiting_iaa_confirmation", None)
    assert after["rounds"][0]["iaaStatus"] == "pending"


@pytest.mark.parametrize("before", ["current_cycle", "rounds"])
async def test_going_back_to_draft_during_the_reading_is_not_half_seen(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession, before: str
) -> None:
    """The cycle is open and the task waits, or the cycle is closed and it is a draft."""
    running = await add_running_task(audit_client, audit_db, unassigned=1)
    await end_round(audit_db, running.id)
    task = running.ready
    expected = await _read(task.leader, task)

    read, response = await _change_during(
        app.state.engine.sync_engine,
        before,
        _read(task.leader, task),
        lambda: send_closure(task.leader, task.id, closure(reason="測試用的退回原因")),
    )

    assert response.status_code == 201, response.text
    assert read == expected
    assert (read["status"], read["cycles"][0]["closedAt"]) == ("waiting_iaa_confirmation", None)
    after = await _read(task.leader, task)
    assert (after["status"], after["currentCycleNo"]) == ("draft", None)
    assert after["cycles"][0]["rejectionReason"] == "測試用的退回原因"


@pytest.mark.parametrize("step", ["R1", "R2"])
async def test_the_task_header_is_one_reading_too(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
    step: str,
) -> None:
    """``getTask`` never pairs the old status with the new round."""
    serve_source(ScriptedDatasetSource(item_ids(100)))
    task, body = await _prepared(audit_client, audit_db, step)

    async def header() -> tuple[str, int | None]:
        response = await task.leader.request("GET", f"/api/v1/tasks/{task.id}")
        assert response.status_code == 200, response.text
        data = response.json()["data"]
        return data["status"], data["currentRoundNo"]

    expected = await header()
    engine: Engine = app.state.engine.sync_engine

    read, data = await _publish_during(engine, "current_cycle", header(), task, body)

    assert read == expected
    assert await header() == ("dry_run_in_progress", data["roundNo"])
