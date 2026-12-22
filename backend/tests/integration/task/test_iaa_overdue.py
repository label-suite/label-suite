"""The daily clean-up of jobs that never ended (iaa-calculation-interface design D9; Q3).

Spec ``iaa-calculation`` "滿一小時沒結束的計算由每日工作收尾"; each test names its Scenario. The
clock is injected, so nothing waits for an hour.
"""

import logging
import uuid
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from kombu.exceptions import OperationalError as BrokerUnavailable
from sqlalchemy import event, insert, select, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.core.clock import utc_now
from app.core.db import create_engine
from app.modules.task.iaa_calculation import IaaTicket, attempt_key
from app.modules.task.models import Submission, TaskRun
from app.modules.task.service import (
    IaaDispatchStatus,
    IaaOverdueOutcome,
    IaaOverdueService,
    IaaScheduleService,
)
from app.modules.task.tasks import FAIL_OVERDUE_IAA_JOBS_TASK
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    REQUESTED,
    RoundCase,
    add_iaa_task,
    add_job,
    add_round,
    iaa_lines,
    round_state,
    run_task,
    unreachable_database,
    use_calculator,
    value,
    worker_app,
)
from tests.support.mail import PublishSpy

pytestmark = pytest.mark.integration

HOUR = timedelta(hours=1)
NOW = REQUESTED + HOUR


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _clean_up(app: LabelSuiteCelery, now: datetime = NOW) -> IaaOverdueOutcome:
    with worker_session(app) as db:
        return IaaOverdueService(db, clock=lambda: now).run()


async def _rounds(db: AsyncSession, count: int, **values: Any) -> list[RoundCase]:
    task_id, member_id = await add_iaa_task(db)
    return [await add_round(db, task_id, member_id, closed=True, **values) for _ in range(count)]


async def test_only_unfinished_jobs_a_full_hour_old_fail_and_only_once(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 逾一小時沒有結束的計算由每日工作記為算失敗."""
    waiting, running, recent = await _rounds(account_db, 3)
    done = await add_round(
        account_db, waiting.task_id, waiting.membership_id, status="done", closed=True
    )
    await add_job(account_db, waiting, created_at=NOW - HOUR)
    await add_job(account_db, running, status="running", created_at=NOW - 2 * HOUR)
    await add_job(account_db, recent, created_at=NOW - HOUR + timedelta(seconds=1))
    await add_job(account_db, done, status="done", created_at=NOW - 2 * HOUR)
    untouched = [await round_state(account_db, case) for case in (recent, done)]

    first = _clean_up(worker)

    ended = [await round_state(account_db, case) for case in (waiting, running)]
    assert first == IaaOverdueOutcome(failed=2, complete=True)
    for state in ended:
        assert (state.status, state.job.status) == ("failed", "failed")
        assert (state.job.failure_code, state.job.finished_at) == ("overdue", NOW)
    assert [await round_state(account_db, case) for case in (recent, done)] == untouched

    assert _clean_up(worker) == IaaOverdueOutcome(failed=0, complete=True)
    assert [await round_state(account_db, case) for case in (waiting, running)] == ended


async def test_a_job_that_cannot_be_written_does_not_stop_the_others(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 一份寫入失敗不影響其他份."""
    cases = await _rounds(account_db, 3)
    jobs = [
        await add_job(account_db, case, created_at=REQUESTED - timedelta(minutes=9 - index))
        for index, case in enumerate(cases)
    ]
    lost = jobs[1].hex

    def refuse(*args: Any) -> None:
        """Make the database refuse the write that fails this one job, as a lost connection."""
        statement, parameters = str(args[2]), str(args[3]).replace("-", "")
        if statement.lstrip().upper().startswith("UPDATE") and lost in parameters:
            raise OperationalError(statement, {}, Exception("CANARY-lost"))

    with worker_session(worker):
        pass  # builds the engine, so the listener can attach before the clean-up runs
    engine = worker.worker_database.engine
    assert engine is not None
    event.listen(engine, "before_cursor_execute", refuse)
    try:
        outcome = _clean_up(worker)
    finally:
        event.remove(engine, "before_cursor_execute", refuse)

    assert outcome == IaaOverdueOutcome(failed=2, complete=False)
    assert [(await round_state(account_db, case)).status for case in cases] == [
        "failed",
        "pending",
        "failed",
    ]
    assert (await round_state(account_db, cases[1])).job.status == "pending"

    assert _clean_up(worker) == IaaOverdueOutcome(failed=1, complete=True)
    assert (await round_state(account_db, cases[1])).status == "failed"


async def test_one_run_ends_at_most_500_jobs_the_oldest_first(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 超過一次的上限時留給下一次."""
    [case] = await _rounds(account_db, 1)
    newest = uuid.uuid4()
    await account_db.execute(
        insert(Submission),
        [
            {
                "id": newest if index == 501 else uuid.uuid4(),
                "task_id": case.task_id,
                "task_run_id": case.run_id,
                "submitted_by_membership_id": case.membership_id,
                "idempotency_key": attempt_key(index),
                "request_digest": "0" * 64,
                "created_at": REQUESTED - timedelta(days=1) + timedelta(seconds=index),
            }
            for index in range(501, 0, -1)
        ],
    )
    await account_db.commit()

    first = _clean_up(worker)

    assert first == IaaOverdueOutcome(failed=500, complete=False)
    left = await account_db.scalars(select(Submission.id).where(Submission.status == "pending"))
    assert list(left) == [newest]
    await account_db.rollback()

    assert _clean_up(worker) == IaaOverdueOutcome(failed=1, complete=True)


async def test_an_attempt_finishing_after_the_clean_up_changes_nothing(
    worker: LabelSuiteCelery, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 過期的嘗試不覆蓋目前狀態 (ended by the clean-up while computing)."""
    [case] = await _rounds(account_db, 1)
    job_id = await add_job(account_db, case)
    cleaned: list[IaaOverdueOutcome] = []

    def cleaned_up_meanwhile(_: Any) -> Any:
        cleaned.append(_clean_up(worker))
        return value(0.9)

    use_calculator(monkeypatch, cleaned_up_meanwhile)

    run_task(worker, job_id)

    assert cleaned == [IaaOverdueOutcome(failed=1, complete=True)]
    state = await round_state(account_db, case)
    assert (state.status, state.job.failure_code, state.result) == ("failed", "overdue", None)


async def test_a_job_left_waiting_by_a_down_queue_and_database_is_cleaned_up(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Scenario: 佇列與資料庫同時不能用時留給每日收尾 (the clean-up half)."""
    PublishSpy(error=BrokerUnavailable()).install(monkeypatch)
    [case] = await _rounds(account_db, 1)
    job_id = await add_job(account_db, case)
    engine = create_engine(unreachable_database(tmp_path, postgres_port=None))
    async with async_sessionmaker(engine)() as broken:
        status = await IaaScheduleService(broken, worker).dispatch(IaaTicket(job_id, created=True))
    await engine.dispose()
    assert status is IaaDispatchStatus.QUEUE_UNAVAILABLE
    assert (await round_state(account_db, case)).job.status == "pending"

    _clean_up(worker)

    state = await round_state(account_db, case)
    assert (state.status, state.job.failure_code) == ("failed", "overdue")


async def test_scoring_jobs_of_the_official_run_are_left_alone(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    [case] = await _rounds(account_db, 1)
    await add_job(account_db, case)
    await account_db.execute(
        update(TaskRun)
        .where(TaskRun.id == case.run_id)
        .values(trial_round_id=None, run_type="official_run")
    )
    await account_db.commit()

    assert _clean_up(worker) == IaaOverdueOutcome(failed=0, complete=True)

    assert (await round_state(account_db, case)).job.status == "pending"


async def test_the_daily_task_uses_the_real_clock_and_logs_two_counts(
    worker: LabelSuiteCelery, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    old, recent = await _rounds(account_db, 2)
    await add_job(account_db, old, created_at=utc_now() - HOUR - timedelta(minutes=1))
    await add_job(account_db, recent, created_at=utc_now())

    worker.tasks[FAIL_OVERDUE_IAA_JOBS_TASK].apply(throw=True)

    assert (await round_state(account_db, old)).job.failure_code == "overdue"
    assert (await round_state(account_db, recent)).job.status == "pending"
    assert iaa_lines(caplog) == ["INFO iaaOverdue failed=1 complete=true"]
