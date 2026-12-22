"""The overview is one reading (api-contract §getTaskOverview "和其餘欄位同一次讀出").

A publication is sent while the overview has read some of its rows and not the others. The
answer must be the task from before it, whole, never a draft that already has a round.
PostgreSQL lets the publication commit meanwhile; SQLite lets it do everything but the
commit, which waits the moment the reading takes. Neither refuses it.
"""

import asyncio
from collections.abc import Callable, Coroutine, Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.repository import TrialRoundRepository
from tests.support.browser import Browser
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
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


class Pause:
    """Stops the first call of one ``TrialRoundRepository`` read until it is released."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch, method: str) -> None:
        self.reached, self.go_on = asyncio.Event(), asyncio.Event()
        read = getattr(TrialRoundRepository, method)

        async def paused(repository: TrialRoundRepository, *args: Any) -> Any:
            if not self.reached.is_set():
                self.reached.set()
                await self.go_on.wait()
            return await read(repository, *args)

        monkeypatch.setattr(TrialRoundRepository, method, paused)


@contextmanager
def _publication_commit(engine: Engine) -> Iterator[asyncio.Event]:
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


async def _publish_during(
    engine: Engine, pause: Pause, reading: Coroutine[Any, Any, Any], task: ReadyTask, body: object
) -> tuple[Any, dict[str, Any]]:
    """Publish while ``reading`` is paused; return what it read and what was published.

    PostgreSQL must commit the publication meanwhile, SQLite must let it wait to commit.
    """
    lite = engine.dialect.name == "sqlite"
    started = asyncio.create_task(reading)
    try:
        await asyncio.wait_for(pause.reached.wait(), WAIT_SECONDS)
        with _publication_commit(engine) as committing:
            publishing = asyncio.create_task(send_publication(task.leader, task.id, body))
            await asyncio.wait_for(committing.wait(), WAIT_SECONDS)
            await asyncio.wait({publishing}, timeout=1.0 if lite else WAIT_SECONDS)
        committed_meanwhile = publishing.done()
    finally:
        pause.go_on.set()

    read = await started
    response = await publishing
    assert response.status_code == 201, response.text
    assert committed_meanwhile is not lite
    data: dict[str, Any] = response.json()["data"]
    return read, data


@pytest.mark.parametrize("step", ["R1", "R2"])
@pytest.mark.parametrize("before", ["current_cycle", "rounds"])
async def test_a_publication_during_the_reading_is_not_half_seen(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
    monkeypatch: pytest.MonkeyPatch,
    before: str,
    step: str,
) -> None:
    """The publication arrives after the task was read and before ``before`` is."""
    serve_source(ScriptedDatasetSource(item_ids(100)))
    task, body = await _prepared(audit_client, audit_db, step)
    expected = await _read(task.leader, task)
    pause = Pause(monkeypatch, before)
    engine: Engine = app.state.engine.sync_engine

    read, data = await _publish_during(engine, pause, _read(task.leader, task), task, body)

    assert read == expected
    after = await _read(task.leader, task)
    assert after["status"] == "dry_run_in_progress"
    assert after["currentRoundNo"] == data["roundNo"]
    assert len(after["rounds"]) == len(expected["rounds"]) + 1


@pytest.mark.parametrize("step", ["R1", "R2"])
async def test_the_task_header_is_one_reading_too(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
    monkeypatch: pytest.MonkeyPatch,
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
    pause = Pause(monkeypatch, "current_cycle")

    read, data = await _publish_during(app.state.engine.sync_engine, pause, header(), task, body)

    assert read == expected
    assert await header() == ("dry_run_in_progress", data["roundNo"])
