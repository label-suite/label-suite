"""A closing action does not move the time a task was last changed (spec task-lifecycle "收尾動作
本身不移動任務的更新時間"; annotation-review-submission D5).

An annotator's task cards stand in the order of that time, so moving it would tell him when
somebody sent a review. The actions go through the real ``ClosingActionRunner``.
"""

import asyncio
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.core.errors import NotFoundError
from app.modules.task.closing import LockedRun
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_list import pick, set_task
from tests.support.annotation_work import WorkRun
from tests.support.arbitration import ruled
from tests.support.browser import Browser
from tests.support.closing import Closer, RunningTask, add_running_task, exclusion_of, run_state
from tests.support.exceptions import leader_of
from tests.support.iaa import worker_app
from tests.support.leader_rulings import let_arbitrate, ruler_of
from tests.support.mail import PublishSpy
from tests.support.publications import ReadyTask
from tests.support.review_sending import ONE, running_of
from tests.support.ruling import court
from tests.support.task_list import (
    BASE_TIME,
    Role,
    item,
    item_ids,
    list_tasks,
    sign_in,
    user_id_of,
)
from tests.support.task_lock import WAIT_SECONDS, held_task, start_waiting, touch
from tests.support.task_members import add_member, json_request, memberships_path
from tests.support.task_settings import create_task, read_detail
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

OLDER, NEWER = BASE_TIME, BASE_TIME + timedelta(days=1)


@pytest.fixture
def celery_app(
    tmp_path: Path, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> Iterator[LabelSuiteCelery]:
    PublishSpy().install(monkeypatch)
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _two_tasks(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[RunningTask, RunningTask, Browser]:
    """Return a task that was changed first, one that was changed last and an annotator of both."""
    first, last = [await add_running_task(client, db, unassigned=2) for _ in range(2)]
    member = await sign_in(
        client, db, "both@example.com", *(Role(each.id, "annotator") for each in (first, last))
    )
    await set_task(db, first.id, updated_at=OLDER)
    await set_task(db, last.id, updated_at=NEWER)
    return first, last, member


async def _created(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, RunningTask]:
    """Return a task made through the real route, so its settings can be read, in its dry run."""
    leader, task_id = await create_task(client, db)
    await add_member(db, task_id, "Rae", "reviewer", plain=None)
    run = await add_trial_round(db, task_id, holders=[None, None])
    await set_task(db, task_id, status="dry_run_in_progress")
    work = WorkRun(task_id, run.cycle_id, run.run_id)
    ready = ReadyTask(task_id, leader, (), ())
    return leader, RunningTask(ready, "dry_run", run.round_id, work, run.slots)


async def _cards(browser: Browser) -> list[str]:
    return [each["taskId"] for each in (await pick(browser, limit=20))["items"]]


async def test_a_card_does_not_move_when_a_review_is_sent(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 送出審核不換任務卡的位置."""
    first, last, annotator = await _two_tasks(audit_client, audit_db)
    before = await _cards(annotator)

    await (await Closer.of(migrated_engine, celery_app, first, "reviewer")).exclude(0)

    state = await run_state(audit_db, first)
    assert before == [str(last.id), str(first.id)]
    assert await _cards(annotator) == before
    assert (state.exclusions, state.status) == (1, "dry_run_in_progress")
    assert state.updated_at == OLDER


@pytest.mark.parametrize("choice", ["reviewer", "neither"])
async def test_a_ruling_does_not_move_the_time_of_the_task(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, choice: str
) -> None:
    """Scenario: 送出審核不換任務卡的位置, of a ruling through its real route."""
    where = await court(audit_client, audit_db, slots=2)
    unit, _ = where.floor.slots
    await where.jia.sent(unit, {ONE: {"decision": "bypass"}})
    task_id = where.floor.ready.id
    last, member = (await _two_tasks(audit_client, audit_db))[1:]
    card = await sign_in(audit_client, audit_db, "cards@example.com", Role(task_id, "annotator"))
    await set_task(audit_db, task_id, updated_at=OLDER)
    before = await _cards(member), await _cards(card)

    await where.settle(unit, ruled(choice=choice))

    state = await run_state(audit_db, await running_of(audit_db, where.floor))
    assert (state.updated_at, state.status) == (OLDER, "dry_run_in_progress")
    assert (await _cards(member), await _cards(card)) == before
    assert str(last.id) in before[0]


async def test_a_leaders_ruling_does_not_move_the_time_of_the_task(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The same scenario, of a ruling of the project leader through its real route."""
    where = await court(audit_client, audit_db, slots=2)
    unit, _ = where.floor.slots
    await where.jia.sent(unit, {ONE: {"decision": "bypass"}})
    await let_arbitrate(where.floor)
    task_id = where.floor.ready.id
    card = await sign_in(audit_client, audit_db, "cards@example.com", Role(task_id, "annotator"))
    await set_task(audit_db, task_id, updated_at=OLDER)
    before = await _cards(card)

    assert (await ruler_of(where.floor).rule(unit))["state"] == "finalized"

    state = await run_state(audit_db, await running_of(audit_db, where.floor))
    assert (state.updated_at, state.status) == (OLDER, "dry_run_in_progress")
    assert await _cards(card) == before


async def test_a_resolution_does_not_move_the_time_of_the_task(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The same scenario, of an exception that is resolved through its real route."""
    where = await court(audit_client, audit_db, slots=2)
    unit, _ = where.floor.slots
    await where.jia.sent(unit, {ONE: {"decision": "bypass"}})
    await where.settle(unit, ruled(choice="neither"))
    task_id = where.floor.ready.id
    card = await sign_in(audit_client, audit_db, "cards@example.com", Role(task_id, "annotator"))
    await set_task(audit_db, task_id, updated_at=OLDER)
    before = await _cards(card)

    await leader_of(where.floor).decide(unit, 1, "exclude")

    state = await run_state(audit_db, await running_of(audit_db, where.floor))
    assert (state.updated_at, state.status) == (OLDER, "dry_run_in_progress")
    assert await _cards(card) == before


async def test_the_time_of_the_list_and_the_settings_is_that_of_a_change_to_the_task(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 任務列表的更新時間不跟著審核變; adding a member still moves it."""
    leader, first = await _created(audit_client, audit_db)
    last = await add_task(audit_db, created_by=await user_id_of(audit_db, "leader@example.com"))
    await add_membership(
        audit_db, task_id=last.id, user_id=last.created_by_user_id, task_role="project_leader"
    )
    await set_task(audit_db, first.id, updated_at=OLDER)
    await set_task(audit_db, last.id, updated_at=NEWER)
    joining = await add_user(audit_db, email="joining@example.com", plain=None)

    async def shown() -> tuple[list[Any], str, str]:
        listed = await list_tasks(leader)
        settings = await read_detail(leader, first.id)
        return item_ids(listed), item(listed, first.id)["updatedAt"], settings["updatedAt"]

    before = await shown()
    await (await Closer.of(migrated_engine, celery_app, first, "reviewer")).exclude(0)
    after = await shown()
    body = {"userId": str(joining.id), "taskRole": "annotator"}
    added = await json_request(leader, "POST", memberships_path(first.id), body)
    joined = _data_of_201(added)
    order, listed_at, set_at = await shown()

    assert before[0] == [last.id, first.id]
    assert after == before
    assert order == [first.id, last.id]
    assert listed_at == set_at == joined["joinedAt"]


def _data_of_201(response: httpx.Response) -> dict[str, Any]:
    """Return the ``data`` of a ``201``."""
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_the_end_of_the_round_is_a_change_of_the_task(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 回合結束時才更新."""
    task = await add_running_task(audit_client, audit_db, unassigned=2)
    await set_task(audit_db, task.id, updated_at=OLDER)
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer")

    await reviewer.exclude(0)
    between = await run_state(audit_db, task)
    await reviewer.exclude(1)
    ended = await run_state(audit_db, task)

    assert (between.status, between.updated_at) == ("dry_run_in_progress", OLDER)
    assert ended.status == "waiting_iaa_confirmation"
    assert isinstance(ended.updated_at, datetime)
    assert ended.updated_at == ended.ended_at > NEWER


async def test_two_actions_still_go_one_after_the_other(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 仍然一個接一個: the second one looks at the run once the first has ended."""
    task = await add_running_task(audit_client, audit_db, unassigned=3)
    await set_task(audit_db, task.id, updated_at=OLDER)
    one, other = [
        await Closer.of(migrated_engine, celery_app, task, "reviewer", nth=n) for n in (0, 1)
    ]
    holding, go_on = asyncio.Event(), asyncio.Event()
    seen: list[str] = []

    async def slow(db: AsyncSession, _locked: LockedRun) -> None:
        db.add(await exclusion_of(db, task.slots[0]))
        await db.flush()
        holding.set()
        await go_on.wait()
        seen.append("first")

    async def quick(_db: AsyncSession, _locked: LockedRun) -> None:
        seen.append("second")

    async with asyncio.timeout(3 * WAIT_SECONDS):
        first = asyncio.create_task(one.run(slow))
        await holding.wait()
        second = await start_waiting(migrated_engine, other.run(quick))
        assert seen == []
        go_on.set()
        await asyncio.gather(first, second)

    state = await run_state(audit_db, task)
    assert seen == ["first", "second"]
    assert (state.exclusions, state.updated_at) == (1, OLDER)


async def test_a_task_that_is_archived_meanwhile_takes_nothing_more(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 仍然一個接一個, the task that was archived while the action waited."""
    task = await add_running_task(audit_client, audit_db, unassigned=2)
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer")
    archived = touch(task.id, archived_at=NEWER, archived_by_user_id=reviewer.principal.user_id)

    async with held_task(migrated_engine, archived):
        waiting = await start_waiting(migrated_engine, reviewer.exclude(0))
    with pytest.raises(NotFoundError):
        await waiting

    assert (await run_state(audit_db, task)).exclusions == 0
