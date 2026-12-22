"""The six ways a task changes its status, and that there is no seventh (spec task-lifecycle "任務
狀態只走六個合法轉換", "每次狀態改變恰好一筆紀錄").

Publishing is #1146 and ending a round is ``test_round_completion.py``; here every status meets
every action a project leader can send. Real login and the real routes.
"""

import uuid
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import TaskMembership
from app.modules.task.statuses import TASK_STATUSES
from tests.support.closing import RunningTask, add_running_task, exclude
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.lifecycle import closure, cycle_state, kept_rows, send_closure
from tests.support.publications import (
    FIRST_ROUND,
    ReadyTask,
    add_ready_task,
    end_round,
    left_behind,
    official,
    published,
    send_publication,
    status_records,
)
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

CHANGED = "TASK_LIFECYCLE_STATE_CHANGED"
COMPLETE = closure("completed")


@pytest.fixture(autouse=True)
def _source(serve_source: Callable[[DatasetItemSource], None]) -> None:
    """Serve a dataset of 100 items."""
    serve_source(ScriptedDatasetSource(item_ids(100)))


async def _leader_id(db: AsyncSession, task: ReadyTask) -> uuid.UUID | None:
    return await db.scalar(
        select(TaskMembership.user_id).where(
            TaskMembership.task_id == task.id, TaskMembership.task_role == "project_leader"
        )
    )


async def _last_change(db: AsyncSession, task: ReadyTask) -> tuple[Any, ...]:
    """Return who made the last status change, from where to where, and its reason code."""
    record = (await status_records(db, task.id))[-1]
    change = record.payload_summary["changes"]["status"]
    details = record.payload_summary["details"]
    return record.actor_user_id, change["from"], change["to"], details


async def test_a_draft_goes_to_its_first_trial_round(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S189] 草稿按新增試標回合進試標中."""
    task = await add_ready_task(audit_client, audit_db)

    await published(task)

    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("dry_run_in_progress", 1)


async def test_the_official_run_starts_from_waiting(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S193] 開始正式標記進正式標記中."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)

    await published(task, official(1))

    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("official_run_in_progress", 1)


async def test_a_change_writes_one_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S195] 狀態改變寫一筆紀錄; the project leader's other two as well."""
    task = await add_ready_task(audit_client, audit_db)
    leader = await _leader_id(audit_db, task)
    assert leader is not None

    await published(task)
    assert await _last_change(audit_db, task) == (
        leader,
        "draft",
        "dry_run_in_progress",
        {"reason_code": "dry_run_published"},
    )
    await end_round(audit_db, task.id)
    assert (await send_closure(task.leader, task.id, closure())).status_code == 201
    assert await _last_change(audit_db, task) == (
        leader,
        "waiting_iaa_confirmation",
        "draft",
        {"reason_code": "returned_to_draft"},
    )
    assert len(await status_records(audit_db, task.id)) == 2

    done = await _in_status(audit_client, audit_db, "official_run_in_progress")
    assert (await send_closure(done.ready.leader, done.id, COMPLETE)).status_code == 201
    assert await _last_change(audit_db, done.ready) == (
        await _leader_id(audit_db, done.ready),
        "official_run_in_progress",
        "completed",
        {"reason_code": "official_run_completed"},
    )
    assert len(await status_records(audit_db, done.id)) == 1


async def test_a_repeat_writes_no_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S196] 值沒變不寫紀錄."""
    task = await add_ready_task(audit_client, audit_db)
    key = uuid.uuid4()
    await published(task, key=key)
    again = await send_publication(task.leader, task.id, FIRST_ROUND, key=key)
    assert again.status_code == 200, again.text
    assert (await cycle_state(audit_db, task.id)).reasons == ("dry_run_published",)

    await end_round(audit_db, task.id)
    waiting = task
    done = await _in_status(audit_client, audit_db, "official_run_in_progress")
    for ready, body, reasons in (
        (waiting, closure(), ("dry_run_published", "returned_to_draft")),
        (done.ready, COMPLETE, ("official_run_completed",)),
    ):
        assert (await send_closure(ready.leader, ready.id, body)).status_code == 201
        before = await cycle_state(audit_db, ready.id)
        assert_status(await send_closure(ready.leader, ready.id, body), 409, CHANGED)
        assert await cycle_state(audit_db, ready.id) == before
        assert before.reasons == reasons


async def test_no_status_is_skipped(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S322] 跳階被擋下."""
    task = await add_ready_task(audit_client, audit_db)
    before = (await cycle_state(audit_db, task.id), await left_behind(audit_db))

    starting = {**FIRST_ROUND, "kind": "official_run"}
    publication = await send_publication(task.leader, task.id, starting)
    completion = await send_closure(task.leader, task.id, COMPLETE)

    assert_status(publication, 409, "TASK_PUBLICATION_STATE_CHANGED")
    assert_status(completion, 409, CHANGED)
    assert (await cycle_state(audit_db, task.id), await left_behind(audit_db)) == before
    assert before[0].status == "draft"


async def test_a_running_trial_does_not_go_back(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S323] 試標中退不回草稿."""
    task = await add_running_task(audit_client, audit_db, held=1)
    before = await cycle_state(audit_db, task.id)

    assert_status(await send_closure(task.ready.leader, task.id, closure()), 409, CHANGED)

    assert await cycle_state(audit_db, task.id) == before
    assert (before.status, before.cycles) == ("dry_run_in_progress", ((None, ""),))


async def _in_status(client: httpx.AsyncClient, db: AsyncSession, status: Any) -> RunningTask:
    """Return a task in ``status`` with nothing left to do in it.

    A draft and a completed task went the whole way there, so both have an earlier cycle.
    """
    if status == "dry_run_in_progress":
        return await add_running_task(client, db, held=1)
    if status in ("draft", "waiting_iaa_confirmation"):
        task = await add_running_task(client, db, held=1)
        await end_round(db, task.id)
        body = closure()
    else:
        task = await add_running_task(client, db, kind="official_run", unassigned=1)
        await exclude(db, task, 0)
        body = COMPLETE
    if status in ("draft", "completed"):
        assert (await send_closure(task.ready.leader, task.id, body)).status_code == 201
    return task


ALLOWED = {
    ("waiting_iaa_confirmation", "returned_to_draft"),
    ("official_run_in_progress", "completed"),
}


@pytest.mark.parametrize("kind", ["returned_to_draft", "completed"])
@pytest.mark.parametrize("status", TASK_STATUSES)
async def test_each_closure_starts_from_one_status(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, status: str, kind: str
) -> None:
    """Scenario: 其餘的起點與動作都被拒絕."""
    task = await _in_status(audit_client, audit_db, status)
    before = (await cycle_state(audit_db, task.id), await kept_rows(audit_db))
    assert before[0].status == status

    response = await send_closure(task.ready.leader, task.id, closure(kind))

    if (status, kind) in ALLOWED:
        assert response.status_code == 201, response.text
        assert (await cycle_state(audit_db, task.id)).status != status
        return
    assert assert_status(response, 409, CHANGED)["errors"] is None
    assert (await cycle_state(audit_db, task.id), await kept_rows(audit_db)) == before
