"""Retrying a failed computation through ``createTaskIaaRetry`` (spec task-lifecycle "專案負責人可以
重試失敗的計算").

Real login and the real route. Which round can be queued again is ``test_iaa_retry.py``; here it
is who is named on the job, what is answered and that the task does not move.
"""

import uuid
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMembership, TaskTrialRound
from tests.support.closing import RunningTask, add_running_task
from tests.support.iaa import RoundCase, RoundState, add_job, round_state
from tests.support.lifecycle import closure, cycle_state, send_closure, send_retry
from tests.support.mail import PublishSpy
from tests.support.publications import add_ready_task, end_round, overview_path
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration


async def _failed(
    client: httpx.AsyncClient, db: AsyncSession, *, iaa_status: str = "failed"
) -> tuple[RunningTask, RoundCase]:
    """Return a task awaiting confirmation whose R1 has one finished job, and that round."""
    task = await add_running_task(client, db, held=1)
    await end_round(db, task.id, iaa_status=iaa_status)
    case = RoundCase(task.id, task.round_id, task.work.run_id, task.ready.reviewers[0])
    await add_job(db, case, status="failed", failure_code="retries_exhausted")
    return task, case


async def _leader_membership(db: AsyncSession, task_id: uuid.UUID) -> uuid.UUID | None:
    return await db.scalar(
        select(TaskMembership.id).where(
            TaskMembership.task_id == task_id, TaskMembership.task_role == "project_leader"
        )
    )


def _retried(response: httpx.Response, task_id: uuid.UUID) -> dict[str, Any]:
    assert response.status_code == 201, response.text
    assert response.headers["Location"] == overview_path(task_id)
    assert response.headers["Cache-Control"] == "private, no-store"
    data: dict[str, Any] = response.json()["data"]
    return data


async def test_a_failed_round_is_queued_again(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """[03-03-S317] 算失敗可以重試."""
    sent = PublishSpy().install(monkeypatch)
    task, case = await _failed(audit_client, audit_db)
    before = await cycle_state(audit_db, task.id)
    (first,) = (await round_state(audit_db, case)).jobs

    data = _retried(await send_retry(task.ready.leader, task.id), task.id)

    assert data == {"cycleNo": 1, "roundNo": 1, "queued": True}
    state = await round_state(audit_db, case)
    assert state.status == "pending"
    kept, added = state.jobs
    assert kept == first
    assert (added.key, added.status) == ("iaa:2", "pending")
    assert added.membership_id == await _leader_membership(audit_db, task.id)
    ((body, _options),) = sent.calls
    assert str(added.id) in str(body)
    after = await cycle_state(audit_db, task.id)
    assert (after.status, after.current, after.cycles, after.reasons) == (
        before.status,
        before.current,
        before.cycles,
        before.reasons,
    )


async def test_a_queue_that_is_down_is_said_and_can_be_retried(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 計算服務連不上."""
    spy = PublishSpy(error=ConnectionError("CANARY-broker")).install(monkeypatch)
    task, case = await _failed(audit_client, audit_db)

    response = await send_retry(task.ready.leader, task.id)
    down = _retried(response, task.id)

    assert down == {"cycleNo": 1, "roundNo": 1, "queued": False}
    assert "CANARY" not in response.text
    state = await round_state(audit_db, case)
    assert (state.status, [job.status for job in state.jobs]) == ("failed", ["failed", "failed"])

    spy.error = None
    assert _retried(await send_retry(task.ready.leader, task.id), task.id)["queued"] is True
    assert len((await round_state(audit_db, case)).jobs) == 3


async def _refused(db: AsyncSession, task: RunningTask, case: RoundCase, body: object) -> None:
    before: tuple[RoundState, Any] = (
        await round_state(db, case),
        await cycle_state(db, task.id),
    )
    response = await send_retry(task.ready.leader, task.id, body)
    assert assert_status(response, 409, "TASK_LIFECYCLE_STATE_CHANGED")["errors"] is None
    assert (await round_state(db, case), await cycle_state(db, task.id)) == before


@pytest.mark.parametrize("iaa_status", ["pending", "done"])
async def test_a_round_that_did_not_fail_is_not_queued(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, iaa_status: str
) -> None:
    """Scenario: 不能重試的回合 (still computing, computed)."""
    task, case = await _failed(audit_client, audit_db, iaa_status=iaa_status)

    await _refused(audit_db, task, case, {"cycleNo": 1, "roundNo": 1})


async def test_only_the_last_ended_round_is_queued(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 不能重試的回合 (an earlier one, one that does not exist, one of no cycle)."""
    task, case = await _failed(audit_client, audit_db)
    await _refused(audit_db, task, case, {"cycleNo": 2, "roundNo": 1})
    await _refused(audit_db, task, case, {"cycleNo": 1, "roundNo": 2})

    latest = await add_trial_round(audit_db, task.id, ended=True, iaa_status="failed")
    first_ended = await audit_db.scalar(
        select(TaskTrialRound.completed_at).where(TaskTrialRound.id == task.round_id)
    )
    assert first_ended is not None
    await audit_db.execute(
        update(TaskTrialRound)
        .where(TaskTrialRound.id == latest.round_id)
        .values(completed_at=first_ended + timedelta(days=1))
    )
    await audit_db.commit()
    await _refused(audit_db, task, case, {"cycleNo": 1, "roundNo": 1})

    second = RoundCase(task.id, latest.round_id, latest.run_id, case.membership_id)
    assert (await round_state(audit_db, second)).jobs == ()


async def test_the_last_ended_round_goes_by_its_numbers_and_not_by_the_clock(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Every R1 was published and ended at the same moment: only the newest cycle's counts.

    Cycles are added until an earlier round has the highest identifier, so an order that falls
    back to the identifier always takes a wrong one.
    """
    sent = PublishSpy().install(monkeypatch)
    task = await add_ready_task(audit_client, audit_db, status="waiting_iaa_confirmation")
    rounds = [await add_trial_round(audit_db, task.id, ended=True, iaa_status="failed")]
    while rounds[-1].round_id == max(row.round_id for row in rounds):
        await close_current_cycle(audit_db, task.id)
        rounds.append(await add_trial_round(audit_db, task.id, ended=True, iaa_status="failed"))
    newest = len(rounds)

    for cycle in range(1, newest):
        response = await send_retry(task.leader, task.id, {"cycleNo": cycle, "roundNo": 1})
        assert_status(response, 409, "TASK_LIFECYCLE_STATE_CHANGED")
    assert sent.calls == []

    response = await send_retry(task.leader, task.id, {"cycleNo": newest, "roundNo": 1})
    assert _retried(response, task.id) == {"cycleNo": newest, "roundNo": 1, "queued": True}


async def test_a_task_whose_round_never_ended_has_nothing_to_retry(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    task = await add_running_task(audit_client, audit_db, held=1)
    case = RoundCase(task.id, task.round_id, task.work.run_id, task.ready.reviewers[0])

    await _refused(audit_db, task, case, {"cycleNo": 1, "roundNo": 1})


async def test_a_round_can_be_retried_after_the_task_went_back_to_draft(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 退回草稿後仍可重試."""
    PublishSpy().install(monkeypatch)
    task, case = await _failed(audit_client, audit_db)
    closed = await send_closure(task.ready.leader, task.id, closure())
    assert closed.status_code == 201, closed.text

    data = _retried(await send_retry(task.ready.leader, task.id), task.id)

    assert data["queued"] is True
    assert (await round_state(audit_db, case)).status == "pending"
    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("draft", None)
