"""A publication that fails part way leaves nothing (spec task-publication "發布全部成立或全部
不成立"; trial-rounds design D9).

The writes of one successful publication are counted first; then the same publication is sent
once per write with that write failing, and once with the commit failing. A write added later
is therefore covered without touching this test. The failure is raised where the driver would
raise it, under the real service, session and database.
"""

import uuid
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import Task
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.publications import (
    FIRST_ROUND,
    ReadyTask,
    add_ready_task,
    end_round,
    left_behind,
    next_round,
    official,
    overview_path,
    published,
    send_publication,
    status_records,
)
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration


async def _state(db: AsyncSession, task: ReadyTask) -> tuple[Any, ...]:
    rows = await left_behind(db)
    stored = (
        await db.execute(
            select(Task.status, Task.updated_at, Task.current_run_cycle_id).where(
                Task.id == task.id
            )
        )
    ).one()
    overview = (await task.leader.request("GET", overview_path(task.id))).json()["data"]
    return (rows, tuple(stored), len(await status_records(db, task.id)), overview)


async def _prepared(client: httpx.AsyncClient, db: AsyncSession, step: str) -> ReadyTask:
    task = await add_ready_task(client, db)
    if step != "R1":
        await published(task)
        await end_round(db, task.id)
    return task


BODIES: dict[str, dict[str, Any]] = {
    "R1": dict(FIRST_ROUND),
    "R2": next_round(1),
    "official": official(1),
}
WRITTEN = {
    "R1": [
        "task",
        "task_run_cycle",
        "task_sample_snapshot",
        "task_trial_round",
        "task_run",
        "task_run_item",
        "task_annotation_assignment",
        "task",
        "audit_events",
    ],
    "R2": [
        "task",
        "task_sample_snapshot",
        "task_trial_round",
        "task_run",
        "task_run_item",
        "task_annotation_assignment",
        "task",
        "audit_events",
    ],
    "official": [
        "task",
        "task_sample_snapshot",
        "task_run",
        "task_run_item",
        "task_annotation_assignment",
        "task",
        "audit_events",
    ],
}


@pytest.mark.parametrize("step", ["R1", "R2", "official"])
async def test_a_failure_at_any_write_or_at_the_commit_leaves_nothing(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
    step: str,
) -> None:
    """[03-03-S222] Scenario: 發布是全有或全無."""
    serve_source(ScriptedDatasetSource(item_ids(100)))
    engine: Engine = app.state.engine.sync_engine
    body = BODIES[step]
    counted = await _prepared(audit_client, audit_db, step)
    with writes_of(engine) as writes:
        await published(counted, body)
    assert writes == WRITTEN[step]

    task = await _prepared(audit_client, audit_db, step)
    before = await _state(audit_db, task)
    key = uuid.uuid4()
    for position in range(1, len(writes) + 1):
        with writes_of(engine, fail_at=position) as reached:
            response = await send_publication(task.leader, task.id, body, key=key)
        assert reached == writes[:position]
        assert_status(response, 500, "INTERNAL_ERROR")
        assert "CANARY" not in response.text
        assert await _state(audit_db, task) == before, f"write {position}: {writes[position - 1]}"

    with writes_of(engine) as reached, failing_commit(engine):
        response = await send_publication(task.leader, task.id, body, key=key)
    assert reached == writes
    assert_status(response, 500, "INTERNAL_ERROR")
    assert await _state(audit_db, task) == before

    assert (await send_publication(task.leader, task.id, body, key=key)).status_code == 201
    assert (await send_publication(task.leader, task.id, body, key=key)).status_code == 200
