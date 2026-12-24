"""The conditional writes of the IAA jobs (iaa-calculation-interface design D6).

Every step moves a job or a round only from the statuses it may leave, so each one is tried
from every status. ``complete`` changes nothing that lasts when any of its rows has moved
on, and the result is replaced by primary key, so a round never has two.
"""

import uuid
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.core.clock import utc_now
from app.modules.task.iaa_calculation import ATTEMPT_LIMIT
from app.modules.task.models import Submission, TaskTrialRound
from app.modules.task.repository import (
    IaaAttemptRepository,
    IaaJobRepository,
    IaaResultValues,
)
from app.modules.task.work_states import SUBMISSION_STATUSES
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    ENDED,
    REQUESTED,
    RoundCase,
    add_iaa_task,
    add_job,
    add_round,
    round_state,
    worker_app,
)

pytestmark = pytest.mark.integration

NOW = REQUESTED + timedelta(minutes=5)
LATER = NOW + timedelta(minutes=5)


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _case(db: AsyncSession, *, status: str = "pending") -> RoundCase:
    task_id, member_id = await add_iaa_task(db)
    return await add_round(db, task_id, member_id, status=status)


def _values(version: str = "scripted/1") -> IaaResultValues:
    return IaaResultValues(
        result_schema_version=1,
        algorithm_version=version,
        input_digest="c" * 64,
        result_payload={"per_output": []},
    )


def _failure(status: str) -> str | None:
    return "internal_error" if status == "failed" else None


@pytest.mark.parametrize("status", SUBMISSION_STATUSES)
async def test_a_job_starts_only_while_it_has_not_ended(
    worker: LabelSuiteCelery, account_db: AsyncSession, status: str
) -> None:
    case = await _case(account_db)
    job_id = await add_job(account_db, case, status=status, failure_code=_failure(status))

    with worker_session(worker) as db:
        started = IaaAttemptRepository(db).start(job_id, "message-1")
        db.commit()

    job = (await round_state(account_db, case)).job
    # The one that runs began days ago, longer than an attempt can take.
    may = status in ("pending", "running")
    assert (started is not None) is may
    assert job.status == ("running" if may else status)
    assert job.celery_task_id == ("message-1" if may else None)
    # What it returns is what is stored: the attempt is known by it.
    assert job.started_at == (started if may else REQUESTED)
    if started is not None:
        assert abs(started - utc_now()) < timedelta(seconds=30)


async def _began(db: AsyncSession, job_id: uuid.UUID, seconds: int) -> None:
    """Move the start of the attempt that runs back by this many seconds."""
    job = await db.get_one(Submission, job_id, populate_existing=True)
    assert job.started_at is not None
    job.started_at -= timedelta(seconds=seconds)
    await db.commit()


@pytest.mark.parametrize(
    ("message", "earlier", "seconds", "taken"),
    [
        pytest.param("message-1", (), 290, False, id="the same message while it runs"),
        pytest.param("message-1", (), 300, True, id="the same message after its worker is gone"),
        pytest.param("message-1#1", ("message-1",), 60, True, id="its retry"),
        pytest.param("message-2", (), 60, False, id="another message"),
    ],
)
async def test_a_running_job_is_taken_over_by_its_retry_or_after_the_limit(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    message: str,
    earlier: tuple[str, ...],
    seconds: int,
    taken: bool,
) -> None:
    """Only the database tells the time: neither worker says what its own clock shows."""
    job_id = await add_job(account_db, await _case(account_db))
    with worker_session(worker) as db:
        attempts = IaaAttemptRepository(db)
        first = attempts.start(job_id, "message-1")
        db.commit()
        await _began(account_db, job_id, seconds)

        second = attempts.start(job_id, message, earlier=earlier)
        db.commit()

    assert first is not None
    assert (second is not None) is taken
    assert second is None or second > first - timedelta(seconds=seconds)


async def test_an_attempt_that_was_taken_over_neither_completes_nor_fails_the_job(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    case = await _case(account_db)
    job_id = await add_job(account_db, case)
    with worker_session(worker) as db:
        jobs, attempts = IaaJobRepository(db), IaaAttemptRepository(db)
        lost = attempts.start(job_id, "message-1")
        db.commit()
        assert lost is not None
        lost -= ATTEMPT_LIMIT
        await _began(account_db, job_id, 300)
        now = attempts.start(job_id, "message-1")
        db.commit()
        assert now is not None
        context = jobs.context(job_id)
        assert context is not None

        assert attempts.fail_attempt(job_id, lost, "internal_error", LATER) is False
        # One that could not even begin knows no more than that somebody runs it.
        assert attempts.fail_attempt(job_id, None, "internal_error", LATER) is False
        assert jobs.complete(context, _values(), LATER, started_at=lost) is False
        assert jobs.complete(context, _values(), LATER, started_at=now) is True


@pytest.mark.parametrize(("status", "seconds"), [("pending", 0), ("running", 300)])
async def test_an_attempt_that_could_not_begin_fails_a_job_nobody_runs(
    worker: LabelSuiteCelery, account_db: AsyncSession, status: str, seconds: int
) -> None:
    case = await _case(account_db)
    job_id = await add_job(account_db, case)
    with worker_session(worker) as db:
        attempts = IaaAttemptRepository(db)
        if status == "running":
            assert attempts.start(job_id, "message-1") is not None
            db.commit()
            await _began(account_db, job_id, seconds)

        assert attempts.fail_attempt(job_id, None, "retries_exhausted", NOW) is True
        db.commit()

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("failed", "failed")


async def test_the_context_holds_the_round_and_the_config_frozen_by_its_cycle(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    case = await _case(account_db)
    job_id = await add_job(account_db, case)

    with worker_session(worker) as db:
        context = IaaJobRepository(db).context(job_id)
        missing = IaaJobRepository(db).context(uuid.uuid4())

    assert missing is None
    assert context is not None
    assert (context.submission_id, context.round.task_id) == (job_id, case.task_id)
    assert (context.round.trial_round_id, context.round.task_run_id) == (
        case.trial_round_id,
        case.run_id,
    )
    assert context.config_payload["outputs"] == ["single_label"]


@pytest.mark.parametrize("job_status", SUBMISSION_STATUSES)
@pytest.mark.parametrize("round_status", ["pending", "done", "failed"])
async def test_a_job_completes_only_when_it_runs_and_its_round_waits(
    worker: LabelSuiteCelery, account_db: AsyncSession, job_status: str, round_status: str
) -> None:
    case = await _case(account_db, status=round_status)
    job_id = await add_job(account_db, case, status=job_status, failure_code=_failure(job_status))

    with worker_session(worker) as db:
        repo = IaaJobRepository(db)
        context = repo.context(job_id)
        assert context is not None
        completed = repo.complete(context, _values(), NOW, started_at=REQUESTED)
        if completed:
            db.commit()
        else:
            db.rollback()

    state = await round_state(account_db, case)
    assert completed is (job_status == "running" and round_status == "pending")
    if completed:
        assert (state.status, state.job.status, state.job.finished_at) == ("done", "done", NOW)
        assert state.result is not None
        assert state.result.computed_at == NOW
    else:
        assert (state.status, state.job.status) == (round_status, job_status)
        assert state.result is None


async def test_a_second_result_replaces_the_first(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    case = await _case(account_db)
    for attempt, (version, at) in enumerate((("one/1", NOW), ("two/1", LATER)), start=1):
        job_id = await add_job(account_db, case, status="running", attempt=attempt)
        with worker_session(worker) as db:
            repo = IaaJobRepository(db)
            context = repo.context(job_id)
            assert context is not None
            assert repo.complete(context, _values(version), at, started_at=REQUESTED)
            db.commit()
        if attempt == 1:
            await _reopen(account_db, case)

    result = (await round_state(account_db, case)).result
    assert result is not None
    assert (result.algorithm_version, result.computed_at) == ("two/1", LATER)


async def _reopen(db: AsyncSession, case: RoundCase) -> None:
    await db.execute(
        update(TaskTrialRound)
        .where(TaskTrialRound.id == case.trial_round_id)
        .values(iaa_computation_status="pending")
    )
    await db.commit()


@pytest.mark.parametrize("status", SUBMISSION_STATUSES)
@pytest.mark.parametrize("sources", [("pending",), ("pending", "running")])
async def test_a_job_fails_only_from_the_given_statuses_and_takes_its_round_along(
    worker: LabelSuiteCelery, account_db: AsyncSession, status: str, sources: tuple[str, ...]
) -> None:
    case = await _case(account_db)
    job_id = await add_job(account_db, case, status=status, failure_code=_failure(status))

    with worker_session(worker) as db:
        failed = IaaJobRepository(db).fail_job(job_id, sources, "queue_unavailable", NOW)
        db.commit()

    state = await round_state(account_db, case)
    assert failed is (status in sources)
    if failed:
        assert (state.status, state.job.status) == ("failed", "failed")
        assert (state.job.failure_code, state.job.finished_at) == ("queue_unavailable", NOW)
    else:
        assert (state.status, state.job.status) == ("pending", status)
        assert state.job.failure_code == _failure(status)


async def test_failing_a_job_leaves_other_rounds_and_a_computed_round_alone(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    task_id, member_id = await add_iaa_task(account_db)
    other = await add_round(account_db, task_id, member_id, closed=True)
    done = await add_round(account_db, task_id, member_id, ended_at=ENDED, status="done")
    job_id = await add_job(account_db, done, status="running")

    with worker_session(worker) as db:
        assert IaaJobRepository(db).fail_job(job_id, ("running",), "overdue", NOW)
        db.commit()

    assert (await round_state(account_db, other)).status == "pending"
    assert (await round_state(account_db, done)).status == "done"
