"""The IAA task inside the API process (design D8, D11).

``CELERY_TASK_ALWAYS_EAGER`` only exists on the Lite tier, so these tests use a SQLite file
of their own whatever ``TEST_DATABASE_URL`` says, and both database jobs run them.
"""

from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.modules.task.iaa_calculation import TransientIaaError
from app.modules.task.service import IaaDispatchStatus, IaaScheduleService
from tests.support.iaa import (
    add_iaa_task,
    add_round,
    lite_engine,
    retry_delays,
    round_state,
    use_calculator,
    worker_app,
)
from tests.support.mail import ConnectionAttempts

pytestmark = pytest.mark.integration


async def test_in_process_the_round_is_computed_when_the_dispatch_returns(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 行程內執行時送出後就有結果."""
    attempts = ConnectionAttempts().install(monkeypatch)
    async with lite_engine(tmp_path) as (engine, database):
        with worker_app(database, eager=True, stand_in=True) as app:
            async with async_sessionmaker(engine, expire_on_commit=False)() as db:
                task_id, member_id = await add_iaa_task(db)
                case = await add_round(db, task_id, member_id)
                service = IaaScheduleService(db, app)
                ticket = await service.request(task_id, case.trial_round_id, member_id)
                await db.commit()

                status = await service.dispatch(ticket)

                state = await round_state(db, case)
    assert status is IaaDispatchStatus.QUEUED
    assert (state.status, state.job.status) == ("done", "done")
    assert state.job.celery_task_id == str(ticket.submission_id)
    assert state.result is not None
    assert attempts.count == 0


async def test_in_process_retries_run_out_without_locking_each_other(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Each attempt runs inside the previous one's call, on the same SQLite file."""
    calculator = use_calculator(monkeypatch, TransientIaaError("source_busy"))
    async with lite_engine(tmp_path) as (engine, database):
        with worker_app(database, eager=True) as app:
            async with async_sessionmaker(engine, expire_on_commit=False)() as db:
                task_id, member_id = await add_iaa_task(db)
                case = await add_round(db, task_id, member_id)
                service = IaaScheduleService(db, app)
                ticket = await service.request(task_id, case.trial_round_id, member_id)
                await db.commit()

                with retry_delays() as delays:
                    status = await service.dispatch(ticket)

                state = await round_state(db, case)
    assert status is IaaDispatchStatus.QUEUED
    assert (len(calculator.requests), delays) == (4, [60, 180, 540])
    assert (state.status, state.job.failure_code) == ("failed", "retries_exhausted")
