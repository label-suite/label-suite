"""Submissions that overlap with whatever takes their item away (spec annotation-submission
"和收走作業同時發生時只有一種結果"; design D2).

Whoever is first counts: what was submitted stays, and what was not cannot be written any more.
Excluding (#1258) and handing an item over have no endpoint yet, so they are done here with the
locks those will take, in the global order: task, membership, slot.
"""

import asyncio
import uuid
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.closing import LockedRun
from app.modules.task.models import TaskAnnotationAssignment, TaskMembership
from tests.conftest import make_test_database_settings
from tests.support.annotation_work import WorkRun, slot
from tests.support.annotation_writes import ACTIONS, Action, Desk, add_desk, label, stored
from tests.support.closing import Closer, RunningTask, exclusion_of, run_state
from tests.support.iaa import worker_app
from tests.support.mail import PublishSpy
from tests.support.overlap import in_order
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS, touch
from tests.support.task_members import json_request, membership_path, status_path
from tests.support.trial_rounds import close_current_cycle

pytestmark = pytest.mark.integration

EVENT = "INSERT INTO annotation_history_event"
AUDIT = "INSERT INTO audit_events"
EXCLUSION = "INSERT INTO task_annotation_exclusion"
HAND_OVER = "UPDATE task_annotation_assignment SET assignee_membership_id"


@pytest.fixture
def engine(app: FastAPI, client: httpx.AsyncClient) -> AsyncEngine:
    """Return the engine the app serves its requests with, once ``client`` has started it."""
    found: AsyncEngine = app.state.engine
    return found


async def _written(desk: Desk) -> tuple[list[str], int]:
    """Return the states of the stored answers and how many events there are."""
    return [record.status for record in await desk.records()], len(await desk.events())


async def _last_activity(desk: Desk) -> object:
    return await desk.db.scalar(
        select(TaskMembership.last_activity_at).where(TaskMembership.id == desk.mine.member)
    )


# --- 停用與移除標記員 -------------------------------------------------------------------


async def _end(desk: Desk, how: str) -> httpx.Response:
    leader, task_id, member = desk.mine.task.leader, desk.mine.task.id, desk.mine.member
    if how == "disabled":
        return await json_request(
            leader, "PUT", status_path(task_id, member), {"status": "disabled"}
        )
    return await json_request(leader, "DELETE", membership_path(task_id, member))


@pytest.mark.parametrize("how", ["disabled", "removed"])
@pytest.mark.parametrize(
    ("action", "kept"), [("submission", ["submitted"]), ("draft", ["abandoned"])]
)
async def test_an_annotator_who_leaves_after_a_write(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    how: str,
    action: Action,
    kept: list[str],
) -> None:
    """Scenario: 每一對的兩種先後: a submission keeps its item, a draft is taken back with it."""
    desk = await add_desk(client, account_db)

    sent, ended = await in_order(
        engine, desk.send(action, label()), _end(desk, how), stop_before=EVENT
    )

    assert (sent.status_code, ended.is_success) == (200, True), ended.text
    assert await _written(desk) == (kept, 1)
    holder = desk.mine.member if action == "submission" else None
    assert await slot(account_db, desk.round.slots[0]) == holder


@pytest.mark.parametrize("how", ["disabled", "removed"])
@pytest.mark.parametrize("action", ACTIONS)
async def test_an_annotator_who_leaves_before_a_write(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    how: str,
    action: Action,
) -> None:
    desk = await add_desk(client, account_db)
    revision = await desk.revision()

    ended, sent = await in_order(
        engine,
        _end(desk, how),
        desk.send(action, label(), revision=revision),
        stop_before=AUDIT,
    )

    assert ended.is_success, ended.text
    assert_status(sent, 404, "NOT_FOUND")
    assert await _written(desk) == ([], 0)
    assert await _last_activity(desk) is None
    assert await slot(account_db, desk.round.slots[0]) is None


# --- 排除與改派 -------------------------------------------------------------------------


async def _exclude(engine: AsyncEngine, desk: Desk) -> bool:
    """Exclude the item as #1258 will: lock the task, then the slot, then write it down."""
    async with async_sessionmaker(engine)() as db:
        await db.execute(touch(desk.mine.task.id))
        await _lock(db, desk.round.slots[0])
        db.add(await exclusion_of(db, desk.round.slots[0]))
        await db.commit()
    return True


async def _hand_over(engine: AsyncEngine, desk: Desk) -> bool:
    """Take the item back as #1258 will."""
    async with async_sessionmaker(engine)() as db:
        await db.execute(touch(desk.mine.task.id))
        await _lock(db, desk.round.slots[0])
        await db.execute(
            update(TaskAnnotationAssignment)
            .where(TaskAnnotationAssignment.id == desk.round.slots[0])
            .values(assignee_membership_id=None)
        )
        await db.commit()
    return True


async def _lock(db: AsyncSession, slot_id: uuid.UUID) -> None:
    await db.execute(
        select(TaskAnnotationAssignment.id)
        .where(TaskAnnotationAssignment.id == slot_id)
        .with_for_update()
    )


TAKING = {"excluded": (_exclude, EXCLUSION), "handed over": (_hand_over, HAND_OVER)}


@pytest.mark.parametrize("action", ACTIONS)
@pytest.mark.parametrize("how", TAKING)
async def test_an_item_taken_away_while_a_write_waits_for_it(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    how: str,
    action: Action,
) -> None:
    """Scenario: 等鎖的時候被排除. What the write knew before the wait is out of date."""
    desk = await add_desk(client, account_db)
    revision = await desk.revision()
    take, last = TAKING[how]

    _, sent = await in_order(
        engine,
        take(engine, desk),
        desk.send(action, label(), revision=revision),
        stop_before=last,
    )

    assert_status(sent, 404, "NOT_FOUND")
    assert await _written(desk) == ([], 0)
    assert await _last_activity(desk) is None


@pytest.mark.parametrize("how", TAKING)
async def test_an_item_taken_away_after_a_submission_waits_for_it(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, how: str
) -> None:
    """Scenario: 每一對的兩種先後: what was submitted stays submitted."""
    desk = await add_desk(client, account_db)

    sent, _ = await in_order(
        engine,
        desk.send("submission", label()),
        TAKING[how][0](engine, desk),
        stop_before=EVENT,
    )

    assert sent.status_code == 200, sent.text
    assert await _written(desk) == (["submitted"], 1)


# --- 退回草稿 ---------------------------------------------------------------------------


async def _back_to_draft(engine: AsyncEngine, desk: Desk) -> bool:
    async with async_sessionmaker(engine)() as db:
        await close_current_cycle(db, desk.mine.task.id)
    return True


@pytest.mark.parametrize("action", ACTIONS)
async def test_a_task_that_goes_back_to_draft_never_waits_for_a_write(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, action: Action
) -> None:
    """Scenario: 每一對的兩種先後: the write had looked already, so it counts as the first."""
    desk = await add_desk(client, account_db)

    sent, _ = await in_order(
        engine,
        desk.send(action, label()),
        _back_to_draft(engine, desk),
        stop_before=EVENT,
        waits=False,
    )

    assert sent.status_code == 200, sent.text
    assert (await _written(desk))[1] == 1
    assert_status(await desk.send(action, label("neutral")), 404, "NOT_FOUND")


@pytest.mark.parametrize("action", ACTIONS)
async def test_a_task_that_went_back_to_draft_takes_no_write(
    client: httpx.AsyncClient, account_db: AsyncSession, engine: AsyncEngine, action: Action
) -> None:
    """The write is stopped with its first lock taken, before it looks at the run again."""
    desk = await add_desk(client, account_db)
    revision = await desk.revision()
    before = await stored(account_db)
    sending = desk.send(action, label(), revision=revision)

    if engine.dialect.name == "sqlite":
        await _back_to_draft(engine, desk)
        sent = await sending
    else:
        sent, _ = await in_order(
            engine,
            sending,
            _back_to_draft(engine, desk),
            stop_before="FROM task_annotation_assignment WHERE",
            waits=False,
        )

    assert_status(sent, 404, "NOT_FOUND")
    assert (await stored(account_db))[:4] == before[:4]


# --- 最後一筆的收尾 ---------------------------------------------------------------------


@pytest.fixture
def celery_app(
    tmp_path: Path, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> Iterator[LabelSuiteCelery]:
    PublishSpy().install(monkeypatch)
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _running(desk: Desk) -> RunningTask:
    work = WorkRun(desk.mine.task.id, desk.round.cycle_id, desk.round.run_id)
    return RunningTask(desk.mine.task, "dry_run", desk.round.round_id, work, desk.round.slots)


async def test_a_round_does_not_end_while_the_last_submission_is_not_stored(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 每一對的兩種先後: the closing action does not wait, and counts it as missing."""
    desk = await add_desk(client, account_db, texts=["one", "two"])
    leader = await Closer.of(engine, celery_app, _running(desk))

    if engine.dialect.name == "sqlite":
        await leader.exclude(1)
        sent = await desk.send("submission", label())
    else:
        sent, _ = await in_order(
            engine,
            desk.send("submission", label()),
            leader.exclude(1),
            stop_before=EVENT,
            waits=False,
        )

    assert sent.status_code == 200, sent.text
    state = await run_state(account_db, _running(desk))
    assert (state.status, state.submitted, state.exclusions) == ("dry_run_in_progress", 1, 1)


async def test_a_submission_does_not_wait_for_a_closing_action(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """The action holds the task. It counts afterwards, so the round ends with both of them."""
    if engine.dialect.name == "sqlite":
        pytest.skip("SQLite has one writer at a time")
    desk = await add_desk(client, account_db, texts=["one", "two"])
    leader = await Closer.of(engine, celery_app, _running(desk))
    reached, go_on = asyncio.Event(), asyncio.Event()

    async def write(db: AsyncSession, _locked: LockedRun) -> None:
        db.add(await exclusion_of(db, desk.round.slots[1]))
        await db.flush()
        reached.set()
        await go_on.wait()

    async with asyncio.timeout(3 * WAIT_SECONDS):
        closing = asyncio.create_task(leader.run(write))
        await reached.wait()
        sent = await desk.send("submission", label())
        go_on.set()
        await closing

    assert sent.status_code == 200, sent.text
    state = await run_state(account_db, _running(desk))
    assert (state.status, state.submitted) == ("waiting_iaa_confirmation", 1)
    assert_status(await desk.send("submission", label("neutral")), 409, "ANNOTATION_ROUND_CLOSED")
