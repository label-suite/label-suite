"""What ``ClosingActionRunner`` does around the caller's write (system-design L1, §送出失敗).

The reads are replaced and the session is a real one on an empty in-memory database, so these
cases are only about the transaction and what is said about a failure after it.
"""

import logging
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any, cast

import pytest
from celery import Celery
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.auth import Principal
from app.modules.task.closing import ClosingAction, LockedRun, Replayed
from app.modules.task.errors import TaskLifecycleStateChangedError
from app.modules.task.iaa_calculation import IaaTicket
from app.modules.task.repository import (
    CurrentCycle,
    LatestRound,
    TaskDetailRow,
    TaskMembershipRepository,
    TaskMemberWriteRepository,
    TaskRepository,
    TrialRoundRepository,
)
from app.modules.task.service import ClosingActionRunner, RunStateError
from app.modules.task.service import closing_actions as module
from app.modules.task.service.iaa_schedule import IaaScheduleService
from app.modules.task.service.round_completion import CompletedRound, RoundCompletion

TASK, RUN, MEMBER, USER = (uuid.UUID(int=n) for n in range(1, 5))
NOW = datetime(2026, 12, 23, 3, 0, tzinfo=UTC)
ENDED = CompletedRound(
    TASK, uuid.UUID(int=5), uuid.UUID(int=6), IaaTicket(uuid.UUID(int=7), created=True)
)
ACTION = ClosingAction(
    task_id=TASK,
    run_id=RUN,
    principal=Principal(user_id=USER, session_id=uuid.UUID(int=8), role="user"),
    task_role="reviewer",
    stale=TaskLifecycleStateChangedError,
)


@pytest.fixture
async def db() -> AsyncIterator[AsyncSession]:
    engine = create_async_engine("sqlite+aiosqlite://")
    async with AsyncSession(engine) as session:
        yield session
    await engine.dispose()


@pytest.fixture
def runner(db: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> ClosingActionRunner:
    """A runner whose task is locked, in a dry run whose last action is about to be done."""
    trial = LatestRound(uuid.UUID(int=6), RUN, 1, 20, "pending")
    cycle = CurrentCycle(uuid.UUID(int=5), 1, uuid.UUID(int=9), 20, trial, None)

    async def lock(*_: Any) -> bool:
        await db.execute(text("SELECT 1"))
        return True

    def answer(value: object) -> Any:
        async def read(*_: Any) -> Any:
            return value

        return read

    monkeypatch.setattr(TaskMemberWriteRepository, "lock_task", lock)
    monkeypatch.setattr(TaskMembershipRepository, "active_id", answer(MEMBER))
    monkeypatch.setattr(
        TaskRepository, "find_detail", answer(TaskDetailRow(TASK, "Name", "dry_run_in_progress"))
    )
    monkeypatch.setattr(TrialRoundRepository, "current_cycle", answer(cycle))
    monkeypatch.setattr(RoundCompletion, "complete_if_ready", answer(ENDED))
    monkeypatch.setattr(IaaScheduleService, "dispatch", answer(None))
    return ClosingActionRunner(db, cast(Celery, object()), clock=lambda: NOW)


async def test_the_write_gets_the_lock_and_its_value_is_returned(
    runner: ClosingActionRunner, db: AsyncSession
) -> None:
    given: list[LockedRun] = []

    async def write(locked: LockedRun) -> str:
        given.append(locked)
        return "stored"

    assert await runner.run(ACTION, write) == "stored"
    assert given == [LockedRun(TASK, RUN, "dry_run", MEMBER, NOW)]
    assert not db.in_transaction()


@pytest.mark.parametrize("end", ["commit", "rollback"])
async def test_a_write_that_ends_the_transaction_is_a_fault(
    runner: ClosingActionRunner, db: AsyncSession, end: str
) -> None:
    """After that the check would run without the lock."""

    async def write(_locked: LockedRun) -> None:
        await getattr(db, end)()
        await db.execute(text("SELECT 1"))

    with pytest.raises(RunStateError, match="leave the transaction"):
        await runner.run(ACTION, write)


async def test_a_repeat_writes_nothing_and_checks_nothing(
    runner: ClosingActionRunner, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def unexpected(*_: Any) -> None:
        pytest.fail("a repeat must end before this")

    monkeypatch.setattr(RoundCompletion, "complete_if_ready", unexpected)
    monkeypatch.setattr(TaskRepository, "find_detail", unexpected)
    asked: list[uuid.UUID] = []

    async def replay(membership_id: uuid.UUID) -> Replayed[None]:
        asked.append(membership_id)
        return Replayed(None)

    # The first result may itself be ``None``; only a missing ``Replayed`` means "not done yet".
    assert await runner.run(ACTION, unexpected, replay=replay) is None
    assert asked == [MEMBER]


@pytest.mark.parametrize("where", ["dispatch", "after"])
async def test_a_failure_after_the_commit_is_only_logged(
    runner: ClosingActionRunner,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    where: str,
) -> None:
    """The action already stands; the line names no person, answer or message of the error."""

    async def dispatch(*_: Any) -> None:
        raise ZeroDivisionError("CANARY-answer")

    def after(_completed: CompletedRound) -> None:
        raise ZeroDivisionError("CANARY-answer")

    if where == "dispatch":
        monkeypatch.setattr(IaaScheduleService, "dispatch", dispatch)
    else:
        monkeypatch.setattr(module, "after_round_completed", after)

    async def write(_locked: LockedRun) -> str:
        return "CANARY-answer"

    with caplog.at_level(logging.INFO):
        assert await runner.run(ACTION, write) == "CANARY-answer"

    (line,) = [r for r in caplog.records if r.name == "app.modules.task.lifecycle"]
    assert line.levelname == "ERROR"
    assert line.exc_info is None
    said = line.getMessage()
    assert said == (
        f"roundCompleted task={TASK} round={ENDED.round_id} outcome=follow_up_failed "
        "excType=builtins.ZeroDivisionError"
    )
    for hidden in ("CANARY", str(USER), str(MEMBER)):
        assert hidden not in said


async def test_the_log_of_an_ended_round_names_no_person(
    runner: ClosingActionRunner, caplog: pytest.LogCaptureFixture
) -> None:
    async def write(_locked: LockedRun) -> None:
        return None

    with caplog.at_level(logging.INFO):
        await runner.run(ACTION, write)

    (line,) = [r.getMessage() for r in caplog.records if r.name == "app.modules.task.lifecycle"]
    assert line == f"roundCompleted task={TASK} cycle={ENDED.cycle_id} round={ENDED.round_id}"
