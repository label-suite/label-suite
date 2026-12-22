"""Two connections requesting or retrying one round at once (design D6, D11).

On PostgreSQL the first transaction stays open until the second one is really waiting on
its lock, which is checked in ``pg_stat_activity``. SQLite allows one writer at a time, so
there the first confirms before the second writes; both databases must end the same way.
"""

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from pathlib import Path

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.iaa_calculation import IaaTicket
from app.modules.task.models import TaskTrialRound
from app.modules.task.service import IaaScheduleService
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    add_iaa_task,
    add_job,
    add_round,
    round_state,
    task_status,
    worker_app,
)

pytestmark = pytest.mark.integration

WAIT_SECONDS = 10.0

Step = Callable[[IaaScheduleService], Awaitable[IaaTicket | None]]


@pytest.fixture
def celery_app(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


@pytest.fixture
async def sessions(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> AsyncIterator[tuple[AsyncSession, AsyncSession]]:
    factory = async_sessionmaker(migrated_engine, expire_on_commit=False)
    async with factory() as first, factory() as second:
        yield first, second


async def _wait_until_blocked_by(engine: AsyncEngine, holder_pid: int) -> None:
    """Return once another backend waits on a lock ``holder_pid`` holds; fail on timeout."""
    blocked = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE wait_event_type = 'Lock' AND :holder = ANY(pg_blocking_pids(pid))"
    )
    deadline = asyncio.get_running_loop().time() + WAIT_SECONDS
    async with engine.connect() as probe:
        while not await probe.scalar(blocked, {"holder": holder_pid}):
            await probe.rollback()
            if asyncio.get_running_loop().time() > deadline:
                pytest.fail("the second transaction never waited on the first one's lock")
            await asyncio.sleep(0.05)


async def _race(
    engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sessions: tuple[AsyncSession, AsyncSession],
    step: Step,
) -> tuple[IaaTicket | None, IaaTicket | None]:
    """Run ``step`` on both sessions, overlapping where the database can, and commit both."""
    first, second = sessions
    services = [IaaScheduleService(session, celery_app) for session in sessions]
    winner = await step(services[0])
    if engine.dialect.name != "postgresql":
        await first.commit()
        loser = await step(services[1])
        await second.commit()
        return winner, loser
    holder_pid = await first.scalar(text("SELECT pg_backend_pid()"))
    assert isinstance(holder_pid, int)
    waiting = asyncio.ensure_future(step(services[1]))
    try:
        await _wait_until_blocked_by(engine, holder_pid)
    finally:
        await first.commit()
    loser = await asyncio.wait_for(waiting, WAIT_SECONDS)
    await second.commit()
    return winner, loser


async def test_two_requests_at_once_create_one_job(
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    sessions: tuple[AsyncSession, AsyncSession],
) -> None:
    """Scenario: 兩個交易同時排入同一回合."""
    task_id, member_id = await add_iaa_task(account_db)
    case = await add_round(account_db, task_id, member_id)

    winner, loser = await _race(
        migrated_engine,
        celery_app,
        sessions,
        lambda service: service.request(task_id, case.trial_round_id, member_id),
    )

    assert winner is not None and loser is not None
    assert (winner.created, loser.created) == (True, False)
    job = (await round_state(account_db, case)).job
    assert job.id == winner.submission_id == loser.submission_id


async def test_two_retries_at_once_requeue_the_round_once(
    celery_app: LabelSuiteCelery,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    sessions: tuple[AsyncSession, AsyncSession],
) -> None:
    """Scenario: 計算失敗後重新排入，同時按兩次只排入一次."""
    task_id, member_id = await add_iaa_task(account_db)
    case = await add_round(account_db, task_id, member_id, status="failed")
    await add_job(account_db, case, status="failed", failure_code="overdue")

    winner, loser = await _race(
        migrated_engine, celery_app, sessions, lambda service: service.retry(task_id, member_id)
    )

    assert winner is not None and winner.created
    assert loser is None
    state = await round_state(account_db, case)
    assert state.status == "pending"
    assert [(job.key, job.status, job.failure_code) for job in state.jobs] == [
        ("iaa:1", "failed", "overdue"),
        ("iaa:2", "pending", None),
    ]
    assert await account_db.scalar(select(func.count()).select_from(TaskTrialRound)) == 1
    assert await task_status(account_db, task_id) == "waiting_iaa_confirmation"
