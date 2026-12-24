"""One message delivered to two workers (spec iaa-calculation 「過期的嘗試不覆蓋目前狀態」).

A computation may take minutes and hundreds of megabytes, so the second worker has to leave the
job alone and not only its result. On PostgreSQL the first transaction stays open until the second
one is really waiting on its lock. SQLite allows one writer at a time, so there the first commits
before the second begins; both databases must end the same way.
"""

import asyncio
import logging
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.iaa_calculation import (
    ATTEMPT_LIMIT,
    IaaOutcome,
    PermanentIaaError,
    TransientIaaError,
)
from app.modules.task.models import Submission
from app.modules.task.repository import IaaAttemptRepository
from app.modules.task.service import IaaComputationService, IaaRunOutcome
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    RoundCase,
    ScriptedCalculator,
    add_iaa_task,
    add_job,
    add_round,
    iaa_lines,
    retry_delays,
    round_state,
    run_task,
    scripted_selector,
    use_calculator,
    value,
    worker_app,
)
from tests.support.task_lock import WAIT_SECONDS, until_one_waits

pytestmark = pytest.mark.integration


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _case(db: AsyncSession) -> RoundCase:
    task_id, member_id = await add_iaa_task(db, outputs=("alpha",))
    return await add_round(db, task_id, member_id)


async def test_two_workers_at_once_and_one_computes(
    worker: LabelSuiteCelery, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 同一則訊息同時送達兩個背景工作."""
    case = await _case(account_db)
    job_id = await add_job(account_db, case)
    calculator = ScriptedCalculator([value(0.11)])

    def second() -> IaaRunOutcome:
        with worker_session(worker) as db:
            service = IaaComputationService(db, scripted_selector(calculator, "alpha"))
            return service.run(job_id, "message-1")

    with worker_session(worker) as first:
        began = IaaAttemptRepository(first).start(job_id, "message-1")
        assert began is not None
        if migrated_engine.dialect.name == "sqlite":
            first.commit()
            outcome = second()
        else:
            running = asyncio.create_task(asyncio.to_thread(second))
            try:
                await until_one_waits(migrated_engine)
            finally:
                first.commit()
            outcome = await asyncio.wait_for(running, WAIT_SECONDS)

    assert (outcome, calculator.requests) == (IaaRunOutcome.STALE, [])
    state = await round_state(account_db, case)
    assert (state.status, state.job.status, state.job.started_at) == (
        "pending",
        "running",
        began,
    )


def _another_takes(app: LabelSuiteCelery, job_id: uuid.UUID) -> None:
    """Let the attempt that runs be 300 seconds old, and another worker begin with its message."""
    with worker_session(app) as other:
        job = other.get_one(Submission, job_id)
        assert job.started_at is not None
        job.started_at -= ATTEMPT_LIMIT
        other.commit()
        assert IaaAttemptRepository(other).start(job_id, str(job_id)) is not None
        other.commit()


async def test_the_message_of_a_worker_that_is_gone_computes_the_round(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 背景工作中斷之後訊息再送達."""
    case = await _case(account_db)
    job_id = await add_job(account_db, case, status="running")

    with worker_session(worker) as db:
        selector = scripted_selector(ScriptedCalculator([value(0.82)]), "alpha")
        assert IaaComputationService(db, selector).run(job_id, "again") is IaaRunOutcome.DONE

    state = await round_state(account_db, case)
    assert state.result is not None
    assert (state.status, state.result.outputs[0]["value"]) == ("done", 0.82)


@pytest.mark.parametrize(
    ("ends", "retries"),
    [
        pytest.param(value(0.11), 0, id="computes a value"),
        pytest.param(PermanentIaaError("unsupported_shape"), 0, id="fails for good"),
        pytest.param(TransientIaaError("source_busy"), 3, id="has no retry left"),
        pytest.param(TransientIaaError("source_busy"), 0, id="would retry"),
    ],
)
async def test_an_attempt_that_was_taken_over_leaves_the_job_to_the_other(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    ends: IaaOutcome | Exception,
    retries: int,
) -> None:
    """Scenario: 被換手的那一次不改動工作: neither a value, a failure nor a retry."""
    caplog.set_level(logging.INFO)
    case = await _case(account_db)
    job_id = await add_job(account_db, case)

    def overtaken(_: Session) -> IaaOutcome:
        _another_takes(worker, job_id)
        if isinstance(ends, Exception):
            raise ends
        return ends

    calculator = use_calculator(monkeypatch, overtaken, value(0.5), keys=("alpha",))
    with retry_delays() as delays:
        run_task(worker, job_id, retries=retries)

    state = await round_state(account_db, case)
    assert (state.status, state.job.status, state.result) == ("pending", "running", None)
    assert (state.job.failure_code, delays, len(calculator.requests)) == (None, [], 1)
    assert iaa_lines(caplog) == [f"INFO iaaJob={job_id} outcome=stale attempt={retries + 1}"]


async def test_a_retry_the_queue_refuses_fails_nothing_of_the_other(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """The job is taken over after the check and before the failure is written."""
    case = await _case(account_db)
    job_id = await add_job(account_db, case)
    busy = scripted_selector(ScriptedCalculator([TransientIaaError("source_busy")]), "alpha")
    with worker_session(worker) as db:
        ended = IaaComputationService(db, busy)
        with pytest.raises(TransientIaaError):
            ended.run(job_id, str(job_id))
        assert ended.may_retry(job_id) is True
    _another_takes(worker, job_id)

    with worker_session(worker) as db:
        assert ended.on(db).may_retry(job_id) is False
        assert ended.on(db).fail(job_id, "queue_unavailable") is False

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("pending", "running")
