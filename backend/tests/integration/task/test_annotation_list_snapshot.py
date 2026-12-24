"""One answer of the annotation list is one moment (spec annotation-list-access "一個回應裡的內容
讀自同一個時間點"), and costs the same number of statements however much there is.

The change is committed on another connection while the request stands between two statements.
"""

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.service.public_columns import ANSWERS
from app.modules.task.models import TaskMembership
from tests.support.annotation_list import (
    ITEMS,
    SENT,
    TASK,
    TASKS,
    UNTOUCHED,
    member_of,
    ok_data,
    read_as,
    set_task,
    work_on,
)
from tests.support.annotation_volume import add_large_run, add_large_task
from tests.support.annotation_work import WorkRun, add_record
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.pause import read_during
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.task_list import BASE_TIME, Role, sign_in, user_id_of
from tests.support.trial_rounds import RoundRow, add_trial_round

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"

type Change = Callable[[AsyncSession, ReadyTask, RoundRow, uuid.UUID], Awaitable[None]]


async def _submit(db: AsyncSession, task: ReadyTask, run: RoundRow, member: uuid.UUID) -> None:
    work = WorkRun(task.id, run.cycle_id, run.run_id)
    for slot in run.slots[2:]:
        await add_record(db, work, slot, member, "submitted")


async def _disable(db: AsyncSession, _task: ReadyTask, _run: RoundRow, member: uuid.UUID) -> None:
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == member)
        .values(membership_status="disabled")
    )
    await db.commit()


async def _next_round(db: AsyncSession, task: ReadyTask, _: RoundRow, member: uuid.UUID) -> None:
    await add_trial_round(db, task.id, holders=[member])


async def _archive(db: AsyncSession, task: ReadyTask, _run: RoundRow, _member: uuid.UUID) -> None:
    by = await user_id_of(db, CALLER)
    await set_task(db, task.id, archived_at=BASE_TIME, archived_by_user_id=by)


CHANGES: dict[str, Change] = {
    "submitted": _submit,
    "disabled": _disable,
    "next-round": _next_round,
    "archived": _archive,
}


async def _five_items(
    client: httpx.AsyncClient, db: AsyncSession
) -> tuple[ReadyTask, RoundRow, Browser, uuid.UUID]:
    """Return a round of five items, two of them submitted, all of them the caller's."""
    task = await add_ready_task(client, db, status="dry_run_in_progress")
    caller = await sign_in(client, db, CALLER, Role(task.id, "annotator"))
    member = await member_of(db, task.id, CALLER)
    run = await add_trial_round(db, task.id, holders=[member] * 5)
    await work_on(db, task.id, run, [SENT, SENT, UNTOUCHED])
    return task, run, caller, member


@pytest.mark.parametrize("change", CHANGES)
@pytest.mark.parametrize(
    ("part", "before"),
    [
        pytest.param(TASK, "slot_state", id="the-card-before-the-counts"),
        pytest.param(TASK, "SELECT task_run_item.task_run_id", id="the-card-before-the-target"),
        pytest.param(ITEMS, "slot_state", id="the-list-before-the-counts"),
        pytest.param(ITEMS, "ORDER BY task_run_item.list_position", id="the-list-before-the-rows"),
    ],
)
async def test_a_change_during_the_reading_is_not_half_seen(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    app: FastAPI,
    part: str,
    before: str,
    change: str,
) -> None:
    """Scenario: 讀到一半有人動作: the whole answer is from before it."""
    task, run, caller, member = await _five_items(client, account_db)
    usual = ok_data(await read_as(caller, task.id, "annotator", part, runType="dry_run"))

    response = await read_during(
        app.state.engine.sync_engine,
        before,
        read_as(caller, task.id, "annotator", part, runType="dry_run"),
        lambda: CHANGES[change](account_db, task, run, member),
    )

    assert ok_data(response) == usual
    after = await read_as(caller, task.id, "annotator", part, runType="dry_run")
    assert after.status_code == 404 or after.json()["data"] != usual


@pytest.mark.parametrize("change", ["disabled", "archived"])
@pytest.mark.parametrize("part", [TASK, ITEMS])
async def test_losing_the_role_after_the_grant_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, part: str, change: str
) -> None:
    """Scenario: 授權之後才失去角色."""
    task, run, caller, member = await _five_items(client, account_db)

    response = await read_during(
        app.state.engine.sync_engine,
        "JOIN task_config_version",
        read_as(caller, task.id, "annotator", part, runType="dry_run"),
        lambda: CHANGES[change](account_db, task, run, member),
    )

    body = response.json()
    assert (response.status_code, body["code"], body["data"]) == (404, "NOT_FOUND", None)


# --- 句數 ---------------------------------------------------------------------------


async def _statements(app: FastAPI, browser: Browser, path: str, **params: Any) -> list[str]:
    """Return the ``SELECT`` statements one request sends, asked a second time."""
    ok_data(await browser.request("GET", path, params=params))
    with sent_statements(app.state.engine.sync_engine) as sent:
        ok_data(await browser.request("GET", path, params=params))
    return [statement for statement in sent if statement.startswith("SELECT")]


async def test_a_long_list_costs_no_more_statements(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 讀取的句數固定 (10 and 1,000 items)."""
    caller = await sign_in(client, account_db, CALLER)
    user_id = await user_id_of(account_db, CALLER)
    sent: dict[tuple[str, int], int] = {}
    for items in (10, 1_000):
        task = await add_large_task(account_db, user_id, items=items)
        await add_large_run(account_db, task, per_item=1)
        for part in (TASK, ITEMS):
            path = f"/api/v1/tasks/{task.task_id}/acting-roles/annotator/{part}"
            sent[part, items] = len(await _statements(app, caller, path, runType="dry_run"))

    assert sent[TASK, 10] == sent[TASK, 1_000]
    assert sent[ITEMS, 10] == sent[ITEMS, 1_000]
    # The reading itself: the task, the counts, then the target; or the page, how it is named, its
    # texts and the three of what was done last.
    assert sent[ITEMS, 10] == sent[TASK, 10] + 5


async def test_many_tasks_cost_no_more_statements(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 讀取的句數固定 (1 and 20 tasks)."""
    caller = await sign_in(client, account_db, CALLER)
    user_id = await user_id_of(account_db, CALLER)
    sent = []
    for more in (1, 19):
        for _ in range(more):
            task = await add_large_task(account_db, user_id, items=2)
            await add_large_run(account_db, task, per_item=1)
        sent.append(await _statements(app, caller, TASKS, limit=100))

    assert len(sent[0]) == len(sent[1])
    # Two cells, the total, the page and the counts. A cell is two statements, and PostgreSQL is
    # asked once whether the session has written before the snapshot starts.
    beside = ("account_session", "users", "admin_role_permission_version", "pg_current_xact_id")
    assert len([each for each in sent[1] if not any(name in each for name in beside)]) == 5


async def test_the_first_question_about_a_version_costs_no_more(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """A process that knows nothing of a dataset yet does not look through it for one list."""
    caller = await sign_in(client, account_db, CALLER)
    user_id = await user_id_of(account_db, CALLER)
    task = await add_large_task(account_db, user_id, items=10)
    await add_large_run(account_db, task, per_item=1)
    path = f"/api/v1/tasks/{task.task_id}/acting-roles/annotator/{ITEMS}"
    usual = len(await _statements(app, caller, path, runType="dry_run"))
    ANSWERS.clear()

    with sent_statements(app.state.engine.sync_engine) as sent:
        ok_data(await caller.request("GET", path, params={"runType": "dry_run"}))

    assert len([each for each in sent if each.startswith("SELECT")]) == usual
