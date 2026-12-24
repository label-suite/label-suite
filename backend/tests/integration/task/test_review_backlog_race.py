"""The job that clears the backlog, stopped halfway and crossed with a change of the reviewers.

Real connections in a given order on both databases: whoever is first is stopped inside its
transaction, and goes on once the other one has asked for the same lock (spec review-assignment
"送出只做固定的工作，積欠的另外分", "同時發生時不留下該分而沒分的單位也不互相卡住").
"""

import asyncio
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Literal

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Connection, Engine, event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.repository import review_hand_out
from app.modules.task.service.review_backlog import ASSIGN_WAITING_REVIEWS_TASK
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.support.iaa import worker_app
from tests.support.pause import Pause
from tests.support.review_floor import Floor, add_floor
from tests.support.task_lock import WAIT_SECONDS, until_one_waits

pytestmark = pytest.mark.integration

JIA, YI = range(2)
JOB_LOCK = "UPDATE task_run SET item_count"
"""The first write of each portion of the job."""
ASSIGN = "UPDATE annotation_review_unit SET reviewer_membership_id"
"""What follows once a portion was decided."""
WAITING = "SELECT annotation_review_unit.assignment_id, task_annotation_assignment.dataset_item_id"
"""A change of a member stands here with the run locked."""

type Change = Literal["disabled", "removed", "joined"]
CHANGES: tuple[Change, ...] = ("disabled", "removed", "joined")


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _job(worker: LabelSuiteCelery, floor: Floor) -> Any:
    """Do the job of the floor's run as the worker does, and return Celery's result."""
    args = (str(floor.ready.id), str(floor.work.run_id))
    return worker.tasks[ASSIGN_WAITING_REVIEWS_TASK].apply(args=args)


@contextmanager
def _before(act: Callable[[Connection, str], None]) -> Iterator[None]:
    """Call ``act`` with every statement of every connection before it is sent."""

    def listen(conn: Connection, _cursor: Any, statement: str, *_: Any) -> None:
        act(conn, " ".join(statement.split()))

    event.listen(Engine, "before_cursor_execute", listen)
    try:
        yield
    finally:
        event.remove(Engine, "before_cursor_execute", listen)


async def _seen(signal: threading.Event) -> None:
    assert await asyncio.to_thread(signal.wait, WAIT_SECONDS), "it never got there"


async def _nothing_is_left_behind(floor: Floor, gone: bool) -> None:
    pending = await floor.pending()
    assert None not in pending, "a review waits although somebody can review"
    assert not gone or floor.reviewers[JIA] not in pending, "a review of somebody who left"
    assert sum(pending.values()) == len(floor.prepared)


async def test_a_job_that_fails_halfway_keeps_what_it_gave_and_can_be_started_again(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 背景工作做到一半失敗後再做一次."""
    floor = await add_floor(client, account_db, reviewers=2, pending=[None] * 10, slots=0)
    monkeypatch.setattr(review_hand_out, "PORTION", 4)
    portions = 0

    def fail(_conn: Connection, statement: str) -> None:
        nonlocal portions
        portions += statement.startswith(JOB_LOCK)
        if portions == 2 and statement.startswith(ASSIGN):
            raise RuntimeError("the process was killed")

    with _before(fail):
        result = await asyncio.to_thread(_job, worker, floor)
    halfway = await floor.units()

    assert not result.successful()
    given = {slot: who for slot, who in halfway.items() if who is not None}
    assert set(given) == set(floor.prepared[:4])
    assert (await asyncio.to_thread(_job, worker, floor)).successful()
    after = await floor.units()
    assert {slot: after[slot] for slot in given} == given
    assert await floor.pending() == dict.fromkeys(floor.reviewers, 5)


async def _change(floor: Floor, change: Change, user_id: Any) -> None:
    """Change the reviewers through the real route; it must succeed."""
    if change == "joined":
        await floor.join(user_id)
        return
    member = floor.reviewers[JIA]
    done = floor.remove(member) if change == "removed" else floor.set_status(member, change)
    assert (await done).is_success


@pytest.mark.parametrize("change", CHANGES)
async def test_the_reviewers_change_while_a_job_hands_out(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    worker: LabelSuiteCelery,
    change: Change,
) -> None:
    """Scenario: 背景工作和審核員異動同時發生.

    The job has the run and has decided; the change waits, and sees what was given.
    """
    floor = await add_floor(client, account_db, reviewers=2, pending=[None] * 6, slots=0)
    user = await add_user(account_db, email="new@example.com")
    decided, asked, go_on = threading.Event(), threading.Event(), threading.Event()

    def watch(conn: Connection, statement: str) -> None:
        if conn.dialect.is_async:
            if statement.startswith("UPDATE task SET"):
                asked.set()
        elif statement.startswith(ASSIGN) and not decided.is_set():
            decided.set()
            assert go_on.wait(WAIT_SECONDS)

    with _before(watch):
        job = asyncio.create_task(asyncio.to_thread(_job, worker, floor))
        await _seen(decided)
        changing = asyncio.create_task(_change(floor, change, user.id))
        try:
            await _seen(asked)
            await _until_it_waits(app)
            assert not changing.done()
        finally:
            go_on.set()
        async with asyncio.timeout(3 * WAIT_SECONDS):
            result, _ = await job, await changing

    assert result.successful(), result.traceback
    await _nothing_is_left_behind(floor, gone=change != "joined")


@pytest.mark.parametrize("change", CHANGES)
async def test_a_job_starts_while_the_reviewers_change(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    worker: LabelSuiteCelery,
    change: Change,
) -> None:
    """Scenario: 背景工作和審核員異動同時發生.

    The change has the run; the job waits, and decides by the reviewers there are then.
    """
    floor = await add_floor(client, account_db, reviewers=2, pending=[None] * 6, slots=0)
    user = await add_user(account_db, email="new@example.com")
    asked = threading.Event()

    def watch(conn: Connection, statement: str) -> None:
        if not conn.dialect.is_async and statement.startswith(JOB_LOCK):
            asked.set()

    with _before(watch), Pause(app.state.engine.sync_engine, WAITING) as pause:
        changing = asyncio.create_task(_change(floor, change, user.id))
        async with asyncio.timeout(WAIT_SECONDS):
            await pause.reached.wait()
        job = asyncio.create_task(asyncio.to_thread(_job, worker, floor))
        try:
            await _seen(asked)
            await _until_it_waits(app)
            assert not job.done()
        finally:
            pause.go_on.set()
        async with asyncio.timeout(3 * WAIT_SECONDS):
            await changing
            result = await job

    assert result.successful(), result.traceback
    await _nothing_is_left_behind(floor, gone=change != "joined")


async def _until_it_waits(app: FastAPI) -> None:
    """Return once PostgreSQL shows who waits; SQLite has no view of it, the attempt is enough."""
    engine: AsyncEngine = app.state.engine
    if engine.dialect.name != "sqlite":
        await until_one_waits(engine)
