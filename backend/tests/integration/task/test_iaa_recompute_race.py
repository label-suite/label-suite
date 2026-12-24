"""Requeuing the rounds of the stand-in while somebody else is at the same round (design D6).

On PostgreSQL the first transaction stays open until the second one is really waiting on its
lock. SQLite allows one writer at a time, so there the first commits before the second begins;
both databases must end the same way.
"""

import asyncio
from collections.abc import Iterator
from pathlib import Path

import pytest
from kombu.exceptions import OperationalError as BrokerUnavailable
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.repository import IaaRecomputeRepository
from app.modules.task.service import (
    IaaRecomputeOutcome,
    IaaRecomputeService,
    IaaScheduleService,
)
from app.modules.task.service.iaa_recompute import STAND_IN_VERSIONS
from app.modules.task.service.iaa_schedule import new_job
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    REQUESTED,
    RoundCase,
    add_iaa_task,
    add_job,
    add_round,
    round_state,
    run_task,
    worker_app,
)
from tests.support.mail import PublishSpy
from tests.support.task_lock import WAIT_SECONDS, until_one_waits

pytestmark = pytest.mark.integration


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _old_round(db: AsyncSession, tmp_path: Path) -> RoundCase:
    """Write a round the stand-in computed."""
    task_id, member_id = await add_iaa_task(db)
    case = await add_round(db, task_id, member_id)
    with worker_app(make_test_database_settings(tmp_path), stand_in=True) as before:
        run_task(before, await add_job(db, case))
    return case


def _run(app: LabelSuiteCelery) -> IaaRecomputeOutcome:
    with worker_session(app) as db:
        return IaaRecomputeService(db, app).run()


async def test_two_daily_runs_at_once_requeue_a_round_once(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    case = await _old_round(account_db, tmp_path)
    spy = PublishSpy().install(monkeypatch)
    with worker_session(worker) as first:
        rounds = IaaRecomputeRepository(first)
        [found] = rounds.computed_by(STAND_IN_VERSIONS, 2)
        first.rollback()
        job = rounds.requeue(
            found,
            STAND_IN_VERSIONS,
            lambda number, member: new_job(found, member, number, REQUESTED),
        )
        assert job is not None
        if migrated_engine.dialect.name == "sqlite":
            first.commit()
            second = _run(worker)
        else:
            running = asyncio.create_task(asyncio.to_thread(_run, worker))
            try:
                await until_one_waits(migrated_engine)
            finally:
                first.commit()
            second = await asyncio.wait_for(running, WAIT_SECONDS)

    assert second == IaaRecomputeOutcome(queued=0, complete=True)
    state = await round_state(account_db, case)
    assert (state.status, state.result, spy.calls) == ("pending", None, [])
    assert [(each.key, each.status) for each in state.jobs] == [
        ("iaa:1", "done"),
        ("iaa:2", "pending"),
    ]


async def test_a_retry_and_a_daily_run_never_both_take_a_round(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The queue refuses the job, so the round has failed; then the project leader retries it
    while the daily job runs again."""
    case = await _old_round(account_db, tmp_path)
    PublishSpy(error=BrokerUnavailable()).install(monkeypatch)
    assert _run(worker) == IaaRecomputeOutcome(queued=0, complete=False)
    spy = PublishSpy().install(monkeypatch)

    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as leader:
        ticket = await IaaScheduleService(leader, worker).retry(case.task_id, case.membership_id)
        assert ticket is not None
        # The retry is not committed yet; the daily run looks for results and finds none.
        assert await asyncio.wait_for(
            asyncio.to_thread(_run, worker), WAIT_SECONDS
        ) == IaaRecomputeOutcome(queued=0, complete=True)
        await leader.commit()

    state = await round_state(account_db, case)
    assert (state.status, state.result, spy.calls) == ("pending", None, [])
    assert [(each.key, each.status) for each in state.jobs] == [
        ("iaa:1", "done"),
        ("iaa:2", "failed"),
        ("iaa:3", "pending"),
    ]
