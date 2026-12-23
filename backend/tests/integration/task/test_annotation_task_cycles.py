"""Which cycle, round and run the annotation list shows (spec annotation-list-access; #773
system-design §看的是哪一次執行).

It is always the latest round of the current cycle or that cycle's official run. Going back to
draft and publishing again are the real actions of #1146 and #1147.
"""

import uuid
from collections.abc import Sequence
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskConfigVersion
from app.modules.task.repository import AnnotationTaskRepository, TrialRoundRepository
from app.modules.task.statuses import TaskStatus
from tests.factories.tasks import add_task
from tests.support.annotation_list import (
    SENT,
    TASK,
    member_of,
    ok_data,
    pick,
    read_as,
    set_task,
    work_on,
)
from tests.support.browser import Browser
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import add_ready_task, end_round, published
from tests.support.task_list import Role, add_creator, sign_in, user_id_of
from tests.support.trial_rounds import add_official_run, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"


async def _all(caller: Browser, task_id: uuid.UUID, run_type: str) -> tuple[Any, Any, int]:
    """Return the cycle, the round and the number of items the card tells."""
    data = ok_data(await read_as(caller, task_id, "annotator", TASK, runType=run_type))
    return data["cycleNo"], data["roundNo"], data["itemCount"]


async def test_earlier_rounds_and_closed_cycles_are_out_of_reach(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 較早的回合與已關閉的那一輪."""
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    caller = await sign_in(client, account_db, CALLER, Role(task.id, "annotator"))
    me = await member_of(account_db, task.id, CALLER)
    for count in (7, 6):
        run = await add_trial_round(account_db, task.id, holders=[me] * count, ended=True)
        await work_on(account_db, task.id, run, [SENT] * count)
    await close_current_cycle(account_db, task.id)
    await add_trial_round(account_db, task.id, holders=[me] * 2)
    await set_task(account_db, task.id, status="dry_run_in_progress")

    assert await _all(caller, task.id, "dry_run") == (2, 1, 2)
    assert await _all(caller, task.id, "official_run") == (None, None, 0)
    [picked] = (await pick(caller, runNo=1, cycleNo=1))["items"]
    assert picked["workStats"]["completionRate"] == 0.0
    for extra in ({"cycleNo": 1}, {"roundNo": 1}, {"runId": str(run.run_id)}):
        data = ok_data(
            await read_as(caller, task.id, "annotator", TASK, runType="dry_run", **extra)
        )
        assert data["itemCount"] == 2


async def test_a_draft_again_shows_the_next_cycle_and_what_was_published(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Going back to draft and publishing again are the real actions (#1146, #1147)."""
    task = await add_ready_task(audit_client, audit_db, min_annotators=2, annotators=2)
    caller = await sign_in(audit_client, audit_db, CALLER, Role(task.id, "annotator"))
    await published(task)
    before = await _all(caller, task.id, "dry_run")
    await end_round(audit_db, task.id)
    closed = await send_closure(task.leader, task.id, closure())
    assert closed.status_code == 201, closed.text
    await _new_settings(audit_db, task.id, ["free_text"])

    [picked] = (await pick(caller))["items"]
    card = ok_data(await read_as(caller, task.id, "annotator", TASK, runType="dry_run"))
    official = await _all(caller, task.id, "official_run")

    assert before[:2] == (1, 1)
    assert before[2] > 0
    assert (picked["runType"], picked["workStats"]) == ("dry_run", None)
    for shown in (picked, card):
        assert [each["key"] for each in shown["outputTypes"]] == ["single_label"]
    assert (card["cycleNo"], card["roundNo"], card["itemCount"]) == (2, 1, 0)
    assert (card["workStats"], card["resumeDatasetItemId"]) == (None, None)
    assert official == (None, None, 0)

    await published(task)
    card = ok_data(await read_as(caller, task.id, "annotator", TASK, runType="dry_run"))
    assert (card["cycleNo"], card["roundNo"], card["itemCount"]) == (2, 1, before[2])
    assert [each["key"] for each in card["outputTypes"]] == ["free_text"]


async def _new_settings(db: AsyncSession, task_id: uuid.UUID, outputs: Sequence[str]) -> None:
    """Give the draft another current configuration, as saving its settings does."""
    task = await db.get_one(Task, task_id, populate_existing=True)
    old = await db.get_one(TaskConfigVersion, task.current_config_version_id)
    highest = await db.scalar(
        select(func.max(TaskConfigVersion.version_no)).where(TaskConfigVersion.task_id == task_id)
    )
    new = TaskConfigVersion(
        id=uuid.uuid4(),
        task_id=task_id,
        version_no=(highest or 0) + 1,
        config_payload={**old.config_payload, "outputs": list(outputs)},
        content_digest="1" * 64,
    )
    db.add(new)
    await db.flush()
    task.current_config_version_id = new.id
    await db.commit()


@pytest.mark.parametrize(
    "status",
    [
        "dry_run_in_progress",
        "waiting_iaa_confirmation",
        "official_run_in_progress",
        "completed",
        "draft",
    ],
)
async def test_the_runs_are_those_of_the_current_cycle(
    client: httpx.AsyncClient, account_db: AsyncSession, status: TaskStatus
) -> None:
    """Both stages point where ``current_cycle`` points, in progress or not."""
    creator = await add_creator(account_db)
    task = await add_task(account_db, created_by=creator, status="dry_run_in_progress")
    await sign_in(client, account_db, CALLER, Role(task.id, "annotator"))
    await add_trial_round(account_db, task.id, ended=True)
    await close_current_cycle(account_db, task.id)
    await add_trial_round(account_db, task.id, ended=True)
    latest = await add_trial_round(account_db, task.id, ended=status != "dry_run_in_progress")
    official = None
    if status in ("official_run_in_progress", "completed"):
        official = await add_official_run(account_db, task.id, round_id=latest.round_id)
    if status == "draft":
        await close_current_cycle(account_db, task.id)
    await set_task(account_db, task.id, status=status)
    user_id = await user_id_of(account_db, CALLER)

    row = await AnnotationTaskRepository(account_db).find(task.id, user_id, "annotator")
    current = await TrialRoundRepository(account_db).current_cycle(task.id)

    assert row is not None
    assert (row.cycle_no, row.is_current) == (2, status != "draft")
    if current is None:
        assert (row.run_id("dry_run"), row.run_id("official_run")) == (None, None)
        assert status == "draft"
        return
    assert current.latest_round is not None
    assert (row.round_no, row.run_id("dry_run")) == (2, current.latest_round.run_id)
    assert row.run_id("dry_run") == latest.run_id
    assert row.run_id("official_run") == current.official_run_id
    assert current.official_run_id == (None if official is None else official.run_id)
    assert row.dataset_version_id == current.dataset_version_id
