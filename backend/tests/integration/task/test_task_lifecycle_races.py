"""Lifecycle actions that arrive late, twice or together with something else (spec task-lifecycle
"過時的畫面不能推進任務", "專案負責人可以重試失敗的計算", "三個動作只給專案負責人";
system-design §並行).

Two connections really overlap: the first request is stopped inside its transaction, with the
task locked, and only goes on once ``start_waiting`` has seen the second one at the lock.
"""

import asyncio
from collections.abc import Callable, Coroutine, Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.errors import TaskLifecycleStateChangedError
from app.modules.task.models import Submission, TaskMembership
from app.modules.task.repository import (
    PublicationRepository,
    RunProgressRepository,
    TrialRoundRepository,
)
from tests.conftest import make_test_database_settings
from tests.support.closing import Closer, RunningTask, add_running_task, exclude
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.iaa import worker_app
from tests.support.lifecycle import ACTIONS, Send, closure, cycle_state, send_closure, send_retry
from tests.support.mail import PublishSpy
from tests.support.publications import (
    add_ready_task,
    end_round,
    next_round,
    published,
    send_publication,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in
from tests.support.task_lock import WAIT_SECONDS, held_task, start_waiting, touch

pytestmark = pytest.mark.integration

CHANGED = "TASK_LIFECYCLE_STATE_CHANGED"
COMPLETE = closure("completed")


@pytest.fixture(autouse=True)
def _source(serve_source: Callable[[DatasetItemSource], None]) -> None:
    """Serve a dataset of 100 items."""
    serve_source(ScriptedDatasetSource(item_ids(100)))


@pytest.fixture
def celery_app(
    tmp_path: Path, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> Iterator[LabelSuiteCelery]:
    PublishSpy().install(monkeypatch)
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _one_after_the_other[A, B](
    engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
    paused: tuple[type, str],
    first: Coroutine[Any, Any, A],
    second: Coroutine[Any, Any, B],
) -> tuple[A, asyncio.Task[B]]:
    """Run ``second`` against the lock ``first`` holds; ``first`` always finishes first.

    Args:
        engine: An engine on the test database.
        monkeypatch: Puts the stop in and is undone with the test.
        paused: A method ``first`` calls once it holds the lock; its first call waits there.
        first: The request that gets the lock.
        second: The request that waits for it.

    Returns:
        What the first one answered, and the second one, ended.
    """
    owner, name = paused
    original = getattr(owner, name)
    reached, go_on = asyncio.Event(), asyncio.Event()

    async def stopping(*args: Any, **kwargs: Any) -> Any:
        if not reached.is_set():
            reached.set()
            await go_on.wait()
        return await original(*args, **kwargs)

    monkeypatch.setattr(owner, name, stopping)
    leading = asyncio.create_task(first)
    try:
        await asyncio.wait_for(reached.wait(), WAIT_SECONDS)
        following = await start_waiting(engine, second)
    finally:
        go_on.set()
        await asyncio.wait({leading}, timeout=WAIT_SECONDS)
    await asyncio.wait({following}, timeout=WAIT_SECONDS)
    return await leading, following


CLOSING = (RunProgressRepository, "close_cycle")


async def _waiting(
    client: httpx.AsyncClient, db: AsyncSession, *, iaa_status: str = "done"
) -> RunningTask:
    task = await add_running_task(client, db, held=1)
    await end_round(db, task.id, iaa_status=iaa_status)
    return task


async def test_a_late_repeat_does_not_close_the_next_cycle(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 很晚才到的重送不會關掉新的一輪."""
    task = await _waiting(audit_client, audit_db)
    leader = task.ready.leader
    assert (await send_closure(leader, task.id, closure())).status_code == 201
    await published(task.ready)
    await end_round(audit_db, task.id)
    before = await cycle_state(audit_db, task.id)

    for stale in (closure(), closure(cycle=2, latest=2), closure(cycle=3)):
        assert_status(await send_closure(leader, task.id, stale), 409, CHANGED)

    assert await cycle_state(audit_db, task.id) == before
    assert (before.status, before.current) == ("waiting_iaa_confirmation", 2)
    assert before.cycles[1] == (None, "")


@pytest.mark.parametrize("kind", ["returned_to_draft", "completed"])
async def test_of_two_leaders_who_close_at_once_one_wins(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
    kind: str,
) -> None:
    """Scenario: 兩個人同時退回或同時完成."""
    if kind == "completed":
        task = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)
        await exclude(audit_db, task, 0)
    else:
        task = await _waiting(audit_client, audit_db)
    other = await sign_in(
        audit_client, audit_db, "second@example.com", Role(task.id, "project_leader")
    )

    won, lost = await _one_after_the_other(
        migrated_engine,
        monkeypatch,
        CLOSING,
        send_closure(task.ready.leader, task.id, closure(kind)),
        send_closure(other, task.id, closure(kind)),
    )

    assert won.status_code == 201, won.text
    assert_status(await lost, 409, CHANGED)
    state = await cycle_state(audit_db, task.id)
    assert len(state.reasons) == 1
    assert state.cycles[0][0] == ("completed" if kind == "completed" else "rejected")


async def test_a_publication_after_going_back_finds_a_draft(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 退回和發布同時發生 (going back comes first)."""
    task = await _waiting(audit_client, audit_db)
    leader = task.ready.leader

    closed, publication = await _one_after_the_other(
        migrated_engine,
        monkeypatch,
        CLOSING,
        send_closure(leader, task.id, closure()),
        send_publication(leader, task.id, next_round(1)),
    )

    assert closed.status_code == 201, closed.text
    assert_status(await publication, 409, "TASK_PUBLICATION_STATE_CHANGED")
    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current, len(state.cycles)) == ("draft", None, 1)


async def test_going_back_after_a_publication_finds_a_running_round(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 退回和發布同時發生 (the publication comes first)."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    leader = task.leader

    publication, closed = await _one_after_the_other(
        migrated_engine,
        monkeypatch,
        (PublicationRepository, "find_by_key"),
        send_publication(leader, task.id, next_round(1)),
        send_closure(leader, task.id, closure()),
    )

    assert publication.status_code == 201, publication.text
    assert_status(await closed, 409, CHANGED)
    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("dry_run_in_progress", 1)
    assert state.cycles == ((None, ""),)


async def test_a_closing_action_after_completing_is_refused(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 標記完成和收尾動作同時發生 (completing comes first)."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)
    await exclude(audit_db, task, 0)
    late = await Closer.of(migrated_engine, celery_app, task)

    completed, closing = await _one_after_the_other(
        migrated_engine,
        monkeypatch,
        CLOSING,
        send_closure(task.ready.leader, task.id, COMPLETE),
        late.exclude(0),
    )

    assert completed.status_code == 201, completed.text
    with pytest.raises(TaskLifecycleStateChangedError):
        await closing


async def test_completing_after_a_closing_action_counts_what_it_did(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 標記完成和收尾動作同時發生 (the exclusion comes first and was the last one)."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)
    closer = await Closer.of(migrated_engine, celery_app, task)

    # The runner compares the run after it has the lock and before the action writes.
    _, completed = await _one_after_the_other(
        migrated_engine,
        monkeypatch,
        (TrialRoundRepository, "current_cycle"),
        closer.exclude(0),
        send_closure(task.ready.leader, task.id, COMPLETE),
    )

    response = await completed
    assert response.status_code == 201, response.text
    assert (await cycle_state(audit_db, task.id)).status == "completed"


async def test_of_two_leaders_who_retry_at_once_one_wins(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 兩個人同時重試."""
    PublishSpy().install(monkeypatch)
    task = await _waiting(audit_client, audit_db, iaa_status="failed")
    other = await sign_in(
        audit_client, audit_db, "second@example.com", Role(task.id, "project_leader")
    )

    won, lost = await _one_after_the_other(
        migrated_engine,
        monkeypatch,
        (RunProgressRepository, "numbers_of"),
        send_retry(task.ready.leader, task.id),
        send_retry(other, task.id),
    )

    assert won.status_code == 201, won.text
    assert_status(await lost, 409, CHANGED)
    await audit_db.commit()
    assert await audit_db.scalar(select(func.count()).select_from(Submission)) == 1


@pytest.mark.parametrize("name", list(ACTIONS))
async def test_a_leader_removed_while_waiting_moves_nothing(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    name: str,
) -> None:
    """Scenario: 等待期間失去專案負責人角色."""
    if name == "complete":
        task = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)
        await exclude(audit_db, task, 0)
    else:
        task = await _waiting(audit_client, audit_db, iaa_status="failed")
    send: Send = ACTIONS[name]
    before = await cycle_state(audit_db, task.id)
    leaving = (
        update(TaskMembership)
        .where(TaskMembership.task_id == task.id, TaskMembership.task_role == "project_leader")
        .values(membership_status="removed")
    )

    async with held_task(migrated_engine, touch(task.id), leaving):
        waiting = await start_waiting(migrated_engine, send(task.ready.leader, task.id))
    response = await waiting

    assert_status(response, 404, "NOT_FOUND")
    after = await cycle_state(audit_db, task.id)
    assert (after.status, after.cycles, after.reasons) == (
        before.status,
        before.cycles,
        before.reasons,
    )
    assert await audit_db.scalar(select(func.count()).select_from(Submission)) == 0
