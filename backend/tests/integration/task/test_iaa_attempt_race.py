"""One message delivered to two workers (spec iaa-calculation 「過期的嘗試不覆蓋目前狀態」).

A computation may take minutes and hundreds of megabytes, so the second worker has to leave the
job alone and not only its result. On PostgreSQL the first transaction stays open until the second
one is really waiting on its lock. SQLite allows one writer at a time, so there the first commits
before the second begins; both databases must end the same way.
"""

import asyncio
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.iaa_calculation import ATTEMPT_LIMIT, IaaOutcome
from app.modules.task.repository import IaaJobRepository
from app.modules.task.service import IaaComputationService, IaaRunOutcome
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    REQUESTED,
    RoundCase,
    ScriptedCalculator,
    add_iaa_task,
    add_job,
    add_round,
    round_state,
    scripted_selector,
    value,
    worker_app,
)
from tests.support.task_lock import WAIT_SECONDS, until_one_waits

pytestmark = pytest.mark.integration

SECOND = timedelta(seconds=1)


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
            service = IaaComputationService(
                db, scripted_selector(calculator, "alpha"), clock=lambda: REQUESTED + SECOND
            )
            return service.run(job_id, "message-1")

    with worker_session(worker) as first:
        assert IaaJobRepository(first).start(job_id, "message-1", REQUESTED)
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
        REQUESTED,
    )


async def test_the_message_of_a_worker_that_is_gone_computes_the_round(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 背景工作中斷之後訊息再送達; the attempt that is overtaken writes nothing."""
    case = await _case(account_db)
    job_id = await add_job(account_db, case)
    later = REQUESTED + ATTEMPT_LIMIT

    def overtaken(_: Session) -> IaaOutcome:
        with worker_session(worker) as other:
            again = scripted_selector(ScriptedCalculator([value(0.82)]), "alpha")
            service = IaaComputationService(other, again, clock=lambda: later)
            assert service.run(job_id, "message-1") is IaaRunOutcome.DONE
        return value(0.11)

    with worker_session(worker) as db:
        lost = scripted_selector(ScriptedCalculator([overtaken]), "alpha")
        service = IaaComputationService(db, lost, clock=lambda: REQUESTED)
        assert service.run(job_id, "message-1") is IaaRunOutcome.STALE

    state = await round_state(account_db, case)
    assert state.result is not None
    assert (state.status, state.result.outputs[0]["value"]) == ("done", 0.82)
    assert state.job.started_at == later
