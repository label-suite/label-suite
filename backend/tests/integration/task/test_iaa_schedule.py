"""Requesting a round's IAA and sending it to the queue (iaa-calculation-interface design D7).

Spec ``iaa-calculation``; each test names its Scenario. The caller that ends a dry run
(#1147) does not exist yet, so the tests own the transaction the way it will. Publishes are
recorded with ``PublishSpy``, or really fail against a closed port.
"""

import logging
import uuid
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path

import pytest
from kombu.exceptions import OperationalError as BrokerUnavailable
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.celery_app import LabelSuiteCelery
from app.core.db import create_engine
from app.modules.task.iaa_calculation import COMPUTE_ROUND_IAA_TASK, IaaTicket
from app.modules.task.models import Submission, TaskTrialRound
from app.modules.task.service import IaaDispatchStatus, IaaScheduleService
from tests.conftest import make_test_database_settings
from tests.integration.conftest import CLOSED_LOCAL_PORT
from tests.support.iaa import (
    ENDED,
    REQUESTED,
    RoundCase,
    add_iaa_task,
    add_job,
    add_round,
    iaa_lines,
    round_state,
    run_task,
    task_status,
    unreachable_database,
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


async def _case(db: AsyncSession) -> RoundCase:
    task_id, member_id = await add_iaa_task(db)
    return await add_round(db, task_id, member_id)


async def _job_count(db: AsyncSession) -> int:
    await db.rollback()
    return await db.scalar(select(func.count()).select_from(Submission)) or 0


async def test_ending_a_dry_run_requests_the_computation_in_its_own_transaction(
    service: IaaScheduleService,
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 試標完成時排入計算，結果與算完同時生效."""
    spy = PublishSpy().install(monkeypatch)
    task_id, member_id = await add_iaa_task(account_db)
    case = await add_round(account_db, task_id, member_id, ended_at=None)

    # The caller ends the round and requests its IAA in one transaction.
    await account_db.execute(
        update(TaskTrialRound)
        .where(TaskTrialRound.id == case.trial_round_id)
        .values(completed_at=ENDED)
    )
    ticket = await service.request(task_id, case.trial_round_id, member_id)
    async with async_sessionmaker(migrated_engine)() as other:
        assert (await round_state(other, case)).jobs == ()
    await account_db.commit()

    async with async_sessionmaker(migrated_engine)() as other:
        state = await round_state(other, case)
        assert (state.status, state.result) == ("pending", None)
        assert (state.job.id, state.job.key, state.job.status) == (
            ticket.submission_id,
            "iaa:1",
            "pending",
        )
        assert state.job.membership_id == member_id
        assert spy.calls == []

        assert await service.dispatch(ticket) is IaaDispatchStatus.QUEUED
        run_task(celery_app, ticket.submission_id)

        state = await round_state(other, case)
        assert (state.status, state.job.status) == ("done", "done")
        assert state.result is not None
    assert await task_status(account_db, task_id) == "waiting_iaa_confirmation"


async def test_a_rolled_back_request_leaves_nothing(
    service: IaaScheduleService, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 交易沒有成立時不留下工作."""
    spy = PublishSpy().install(monkeypatch)
    case = await _case(account_db)

    await service.request(case.task_id, case.trial_round_id, case.membership_id)
    await account_db.rollback()

    state = await round_state(account_db, case)
    assert (state.status, state.jobs) == ("pending", ())
    assert spy.calls == []


async def test_a_round_that_is_not_over_or_not_of_the_task_is_refused(
    service: IaaScheduleService, account_db: AsyncSession
) -> None:
    """Scenario: 還沒結束或不屬於這個任務的回合不能排入."""
    task_id, member_id = await add_iaa_task(account_db)
    running = await add_round(account_db, task_id, member_id, ended_at=None)
    other_task, other_member = await add_iaa_task(account_db, email="other@example.com")
    foreign = await add_round(account_db, other_task, other_member)

    for round_id in (running.trial_round_id, foreign.trial_round_id):
        with pytest.raises(ValueError, match="ended round"):
            await service.request(task_id, round_id, member_id)

    assert await _job_count(account_db) == 0


async def test_requesting_twice_creates_one_job_and_sends_one_message(
    service: IaaScheduleService, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 同一回合重複觸發只排入一次."""
    spy = PublishSpy().install(monkeypatch)
    case = await _case(account_db)
    tickets: list[IaaTicket] = []
    statuses: list[IaaDispatchStatus] = []

    for _ in range(2):
        ticket = await service.request(case.task_id, case.trial_round_id, case.membership_id)
        await account_db.commit()
        tickets.append(ticket)
        statuses.append(await service.dispatch(ticket))

    assert [ticket.created for ticket in tickets] == [True, False]
    assert tickets[0].submission_id == tickets[1].submission_id
    assert statuses == [IaaDispatchStatus.QUEUED, IaaDispatchStatus.ALREADY_REQUESTED]
    assert (await round_state(account_db, case)).job.id == tickets[0].submission_id
    assert len(spy.calls) == 1


async def test_the_message_holds_only_the_job_id_and_goes_to_scoring(
    service: IaaScheduleService,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 佇列訊息只有工作的識別."""
    caplog.set_level(logging.INFO)
    spy = PublishSpy().install(monkeypatch)
    case = await _case(account_db)
    ticket = await service.request(case.task_id, case.trial_round_id, case.membership_id)
    await account_db.commit()

    await service.dispatch(ticket)

    [(body, options)] = spy.calls
    job_id = str(ticket.submission_id)
    assert (list(body[0]), body[1]) == ([job_id], {})
    assert options["routing_key"] == "scoring"
    assert options["headers"]["id"] == job_id
    assert options["headers"]["task"] == COMPUTE_ROUND_IAA_TASK
    for hidden in (case.task_id, case.trial_round_id, case.membership_id):
        assert str(hidden) not in str((body, options))
    assert iaa_lines(caplog) == [f"INFO iaaJob={job_id} outcome=queued"]


async def test_an_unreachable_queue_fails_the_round_at_once(
    service: IaaScheduleService, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 送不進佇列時立即記為算失敗; the broker port is really closed."""
    caplog.set_level(logging.INFO)
    case = await _case(account_db)
    ticket = await service.request(case.task_id, case.trial_round_id, case.membership_id)
    await account_db.commit()

    assert await service.dispatch(ticket) is IaaDispatchStatus.QUEUE_UNAVAILABLE

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("failed", "failed")
    assert (state.job.failure_code, state.job.finished_at) == ("queue_unavailable", REQUESTED)
    assert await task_status(account_db, case.task_id) == "waiting_iaa_confirmation"
    [line] = iaa_lines(caplog)
    assert line.startswith(
        f"WARNING iaaJob={ticket.submission_id} outcome=queue_unavailable "
        "reason=queue_unavailable excType="
    )
    assert "CANARY-pw" not in caplog.text


async def test_a_job_already_taken_keeps_its_status(
    service: IaaScheduleService, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 計算已經開始時不蓋掉狀態."""
    PublishSpy(error=BrokerUnavailable()).install(monkeypatch)
    case = await _case(account_db)
    job_id = await add_job(account_db, case, status="running")

    status = await service.dispatch(IaaTicket(job_id, created=True))

    assert status is IaaDispatchStatus.QUEUE_UNAVAILABLE
    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("pending", "running")


@pytest.mark.parametrize("postgres_port", [None, CLOSED_LOCAL_PORT], ids=["sqlite", "postgres"])
async def test_a_down_queue_and_a_down_database_are_one_error_line_and_no_exception(
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    tmp_path: Path,
    postgres_port: int | None,
) -> None:
    """Scenario: 佇列與資料庫同時不能用時留給每日收尾; both connections really fail."""
    PublishSpy(error=BrokerUnavailable("CANARY-broker")).install(monkeypatch)
    case = await _case(account_db)
    job_id = await add_job(account_db, case)
    engine = create_engine(unreachable_database(tmp_path, postgres_port=postgres_port))
    caplog.set_level(logging.INFO)
    try:
        async with async_sessionmaker(engine)() as broken:
            status = await IaaScheduleService(broken, celery_app).dispatch(
                IaaTicket(job_id, created=True)
            )
    finally:
        await engine.dispose()

    assert status is IaaDispatchStatus.QUEUE_UNAVAILABLE
    assert (await round_state(account_db, case)).job.status == "pending"
    [line] = iaa_lines(caplog)
    assert line.startswith(
        f"ERROR iaaJob={job_id} outcome=queue_unavailable reason=not_recorded excType="
    )
    assert "CANARY" not in caplog.text


async def test_a_programming_error_while_recording_is_not_swallowed(
    service: IaaScheduleService, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    PublishSpy(error=BrokerUnavailable()).install(monkeypatch)

    async def broken() -> None:
        raise LookupError("a bug")

    monkeypatch.setattr(account_db, "commit", broken)

    with pytest.raises(LookupError):
        await service.dispatch(IaaTicket(uuid.uuid4(), created=True))


async def test_the_five_situations_can_be_told_apart(
    service: IaaScheduleService,
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 五種情形各自可辨."""
    PublishSpy().install(monkeypatch)
    task_id, member_id = await add_iaa_task(account_db)
    cases = [
        await add_round(
            account_db,
            task_id,
            member_id,
            ended_at=None if index == 0 else ENDED + timedelta(minutes=index),
            closed=True,
        )
        for index in range(5)
    ]
    tickets = [
        await service.request(task_id, case.trial_round_id, member_id) for case in cases[1:4]
    ]
    await account_db.commit()
    for ticket in tickets:
        await service.dispatch(ticket)
    await account_db.execute(
        update(Submission)
        .where(Submission.id == tickets[1].submission_id)
        .values(status="running", started_at=REQUESTED)
    )
    await account_db.commit()
    run_task(celery_app, tickets[2].submission_id)
    PublishSpy(error=BrokerUnavailable()).install(monkeypatch)
    failing = await service.request(task_id, cases[4].trial_round_id, member_id)
    await account_db.commit()
    await service.dispatch(failing)

    states = [await round_state(account_db, case) for case in cases]

    assert [(s.status, [job.status for job in s.jobs]) for s in states] == [
        ("pending", []),
        ("pending", ["pending"]),
        ("pending", ["running"]),
        ("done", ["done"]),
        ("failed", ["failed"]),
    ]
    assert [s.result is not None for s in states] == [False, False, False, True, False]
    assert [[job.failure_code for job in s.jobs] for s in states] == [
        [],
        [None],
        [None],
        [None],
        ["queue_unavailable"],
    ]
