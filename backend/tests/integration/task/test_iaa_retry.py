"""Queueing a failed round again (iaa-calculation-interface design D7; clarification 待決 4, 9).

Spec ``iaa-calculation`` "算失敗後可以重新排入"; each test names its Scenario. Who may retry is
decided by the endpoint (#1147); here only the round's state counts.
"""

from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.models import TaskTrialRound
from app.modules.task.service import IaaDispatchStatus, IaaScheduleService
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership
from tests.support.iaa import (
    ENDED,
    REQUESTED,
    RoundCase,
    add_iaa_task,
    add_job,
    add_round,
    round_state,
    run_task,
    task_status,
    worker_app,
)
from tests.support.mail import PublishSpy

pytestmark = pytest.mark.integration


@pytest.fixture
def celery_app(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path), stand_in=True) as app:
        yield app


@pytest.fixture
def service(account_db: AsyncSession, celery_app: LabelSuiteCelery) -> IaaScheduleService:
    return IaaScheduleService(account_db, celery_app, clock=lambda: REQUESTED)


async def _failed(db: AsyncSession, *, task_status: str = "waiting_iaa_confirmation") -> RoundCase:
    task_id, member_id = await add_iaa_task(db, status=task_status)
    case = await add_round(db, task_id, member_id, status="failed")
    await add_job(db, case, status="failed", failure_code="retries_exhausted")
    return case


async def _rounds(db: AsyncSession) -> int:
    return await db.scalar(select(func.count()).select_from(TaskTrialRound)) or 0


async def test_a_retried_round_is_computed_by_a_new_job_of_the_member_who_retried(
    service: IaaScheduleService,
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 重新排入後算完."""
    PublishSpy().install(monkeypatch)
    case = await _failed(account_db)
    user = await add_user(account_db, email="second@example.com", plain=None)
    presser = await add_membership(
        account_db, task_id=case.task_id, user_id=user.id, task_role="project_leader"
    )
    presser_id = presser.id

    ticket = await service.retry(case.task_id, presser_id)
    assert ticket is not None
    await account_db.commit()

    state = await round_state(account_db, case)
    assert state.status == "pending"
    assert [(job.key, job.status, job.failure_code) for job in state.jobs] == [
        ("iaa:1", "failed", "retries_exhausted"),
        ("iaa:2", "pending", None),
    ]
    assert [job.membership_id for job in state.jobs] == [case.membership_id, presser_id]
    assert (ticket.submission_id, ticket.created) == (state.jobs[1].id, True)
    assert await _rounds(account_db) == 1

    assert await service.dispatch(ticket) is IaaDispatchStatus.QUEUED
    run_task(celery_app, ticket.submission_id)

    state = await round_state(account_db, case)
    assert (state.status, state.jobs[1].status) == ("done", "done")
    assert state.result is not None
    assert state.jobs[0].failure_code == "retries_exhausted"
    assert await task_status(account_db, case.task_id) == "waiting_iaa_confirmation"


@pytest.mark.parametrize("status", ["pending", "done"])
async def test_a_round_that_did_not_fail_cannot_be_retried(
    service: IaaScheduleService,
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    status: str,
) -> None:
    """Scenario: 不是算失敗的回合不能重新排入 (waiting and computed)."""
    task_id, member_id = await add_iaa_task(account_db)
    case = await add_round(account_db, task_id, member_id)
    job_id = await add_job(account_db, case)
    if status == "done":
        run_task(celery_app, job_id)
    before = await round_state(account_db, case)
    assert before.status == status

    assert await service.retry(task_id, member_id) is None
    await account_db.commit()

    assert await round_state(account_db, case) == before


async def test_a_task_without_an_ended_round_cannot_be_retried(
    service: IaaScheduleService, account_db: AsyncSession
) -> None:
    """Scenario: 不是算失敗的回合不能重新排入 (no ended round)."""
    task_id, member_id = await add_iaa_task(account_db)
    assert await service.retry(task_id, member_id) is None
    case = await add_round(account_db, task_id, member_id, ended_at=None)

    assert await service.retry(task_id, member_id) is None

    assert (await round_state(account_db, case)).jobs == ()


async def test_only_the_latest_ended_round_counts_across_cycles(
    service: IaaScheduleService, account_db: AsyncSession
) -> None:
    """Scenario: 只看最新一個已結束的回合."""
    task_id, member_id = await add_iaa_task(account_db)
    older = await add_round(account_db, task_id, member_id, status="failed", closed=True)
    await add_job(account_db, older, status="failed", failure_code="overdue")
    later = ENDED + timedelta(days=1)
    newer = await add_round(
        account_db, task_id, member_id, status="done", ended_at=later, closed=True
    )
    # A round still running is newer still and must not hide the ended ones.
    await add_round(account_db, task_id, member_id, ended_at=None)
    before = [await round_state(account_db, case) for case in (older, newer)]

    assert await service.retry(task_id, member_id) is None
    await account_db.commit()

    assert [await round_state(account_db, case) for case in (older, newer)] == before


async def test_a_task_back_in_draft_can_still_retry(
    service: IaaScheduleService, account_db: AsyncSession
) -> None:
    """Scenario: 退回草稿後仍可重新排入."""
    case = await _failed(account_db, task_status="draft")

    assert await service.retry(case.task_id, case.membership_id) is not None
    await account_db.commit()

    assert (await round_state(account_db, case)).status == "pending"
    assert await task_status(account_db, case.task_id) == "draft"


async def test_a_round_the_queue_refused_can_be_retried(
    service: IaaScheduleService,
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 送不進佇列時立即記為算失敗 (之後可以重新排入這個回合)."""
    task_id, member_id = await add_iaa_task(account_db)
    case = await add_round(account_db, task_id, member_id)
    first = await service.request(task_id, case.trial_round_id, member_id)
    await account_db.commit()
    PublishSpy(error=OSError()).install(monkeypatch)
    assert await service.dispatch(first) is IaaDispatchStatus.QUEUE_UNAVAILABLE
    PublishSpy().install(monkeypatch)

    second = await service.retry(task_id, member_id)
    assert second is not None
    await account_db.commit()
    assert await service.dispatch(second) is IaaDispatchStatus.QUEUED
    run_task(celery_app, second.submission_id)

    state = await round_state(account_db, case)
    assert [(job.status, job.failure_code) for job in state.jobs] == [
        ("failed", "queue_unavailable"),
        ("done", None),
    ]
    assert state.status == "done"
