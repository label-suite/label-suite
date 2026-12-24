"""Computing the rounds of the stand-in again (iaa-computing design D6).

Spec ``iaa-calculation`` 「替身算過的回合換成真正的結果」; each test names its Scenario. The
stand-in writes the old results itself, and the shipped measures compute the new ones.
"""

import logging
import uuid
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from kombu.exceptions import OperationalError as BrokerUnavailable
from sqlalchemy import Update, event, text, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.models import TaskTrialIaaResult, TaskTrialRound
from app.modules.task.service import (
    IaaRecomputeOutcome,
    IaaRecomputeService,
)
from app.modules.task.tasks import REQUEUE_STAND_IN_IAA_ROUNDS_TASK
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    ENDED,
    REQUESTED,
    ResultState,
    RoundCase,
    RoundState,
    add_iaa_task,
    add_job,
    add_round,
    iaa_lines,
    lite_engine,
    round_state,
    run_task,
    task_status,
    worker_app,
)
from tests.support.iaa_answers import AnsweredRound, Sent, add_answered_round, add_answers, paths
from tests.support.mail import PublishSpy
from tests.support.publications import official, overview_path, send_publication
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in

pytestmark = pytest.mark.integration

NOW = REQUESTED + timedelta(days=1)
STAND_IN = "stand-in/1"
AGREED = [{name: Sent({"single_label": paths(label)}) for name in "ab"} for label in "xy"]
"""Two items about which two annotators agree: the agreement is 1."""
SETTINGS = {"single_label": {"label_options": [{"name": name} for name in "xy"]}}


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


@pytest.fixture
def before(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """The worker as it was while the stand-in was on."""
    with worker_app(make_test_database_settings(tmp_path), stand_in=True) as app:
        yield app


def _requeue(app: LabelSuiteCelery) -> IaaRecomputeOutcome:
    with worker_session(app) as db:
        return IaaRecomputeService(db, app, clock=lambda: NOW).run()


async def _by_stand_in(
    before: LabelSuiteCelery, db: AsyncSession, case: RoundCase, ended_at: datetime = ENDED
) -> ResultState:
    """Compute a round with the stand-in; return what it stored."""
    await db.execute(
        update(TaskTrialRound)
        .where(TaskTrialRound.id == case.trial_round_id)
        .values(completed_at=ended_at)
    )
    run_task(before, await add_job(db, case))
    state = await round_state(db, case)
    assert state.result is not None
    assert (state.status, state.result.algorithm_version) == ("done", STAND_IN)
    return state.result


async def _old_rounds(
    before: LabelSuiteCelery, db: AsyncSession, count: int
) -> tuple[list[RoundCase], list[ResultState]]:
    """Write rounds without answers that the stand-in computed, the newest first."""
    task_id, member_id = await add_iaa_task(db)
    cases = [await add_round(db, task_id, member_id, closed=True) for _ in range(count)]
    results = [
        await _by_stand_in(before, db, case, ENDED - timedelta(hours=age))
        for age, case in enumerate(cases)
    ]
    return cases, results


async def _states(db: AsyncSession, cases: Sequence[RoundCase]) -> list[RoundState]:
    return [await round_state(db, case) for case in cases]


async def _three_rounds(
    before: LabelSuiteCelery, worker: LabelSuiteCelery, db: AsyncSession
) -> list[AnsweredRound]:
    """Write three answered rounds of a task; the last one was computed for real."""
    records = [{"text": f"made up {number}"} for number in range(6)]
    first = await add_answered_round(db, AGREED, settings=SETTINGS, records=records)
    items = await _items_of(db)
    rounds = [first]
    for number in (1, 2):
        rounds.append(
            await add_answers(
                db,
                first.case.task_id,
                first.case.membership_id,
                first.annotators,
                items[2 * number :],
                AGREED,
                ("single_label",),
            )
        )
    for number, made in enumerate(rounds[:2]):
        await _by_stand_in(before, db, made.case, ENDED + timedelta(hours=number))
    run_task(worker, await add_job(db, rounds[2].case))
    return rounds


async def _items_of(db: AsyncSession) -> list[uuid.UUID]:
    rows = await db.execute(text("SELECT id FROM dataset_item ORDER BY source_row_no"))
    return [value if isinstance(value, uuid.UUID) else uuid.UUID(value) for (value,) in rows]


async def test_the_rounds_of_the_stand_in_are_computed_again_and_only_once(
    client: httpx.AsyncClient,
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 替身算過的回合重新排入."""
    rounds = await _three_rounds(before, worker, account_db)
    task_id = rounds[0].case.task_id
    leader = await sign_in(client, account_db, "again@example.com", Role(task_id, "project_leader"))
    untouched = await round_state(account_db, rounds[2].case)
    spy = PublishSpy().install(monkeypatch)

    assert _requeue(worker) == IaaRecomputeOutcome(queued=2, complete=True)

    waiting = await _states(account_db, [made.case for made in rounds])
    for made, state in zip(rounds[:2], waiting[:2], strict=True):
        assert (state.status, state.result) == ("pending", None)
        old, new = state.jobs
        assert (old.key, old.status) == ("iaa:1", "done")
        assert (new.key, new.status, new.membership_id) == (
            "iaa:2",
            "pending",
            made.case.membership_id,
        )
    # The message holds the job and nothing else, and is told by the job's own id.
    jobs = [state.jobs[-1].id for state in waiting[:2]]
    assert [(body[0], sent["routing_key"]) for body, sent in spy.calls] == [
        ((str(job),), "scoring") for job in jobs
    ]
    assert [sent["headers"]["id"] for _, sent in spy.calls] == [str(job) for job in jobs]

    async def told() -> list[str]:
        response = await leader.request("GET", overview_path(task_id))
        return [row["iaaStatus"] for row in response.json()["data"]["rounds"]]

    assert await told() == ["pending", "pending", "computed"]

    for job in jobs:
        run_task(worker, job)

    computed = await _states(account_db, [made.case for made in rounds])
    for state in computed[:2]:
        assert state.result is not None
        assert (state.status, state.result.algorithm_version) == ("done", "nominal-alpha/1")
        assert state.result.outputs[0]["value"] == 1
    assert waiting[2] == computed[2] == untouched
    assert await told() == ["computed"] * 3
    assert await task_status(account_db, task_id) == "waiting_iaa_confirmation"

    assert _requeue(worker) == IaaRecomputeOutcome(queued=0, complete=True)
    assert await _states(account_db, [made.case for made in rounds]) == computed


async def test_the_official_run_waits_for_the_new_result(
    client: httpx.AsyncClient,
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 替身算過的回合重新排入, its second half."""
    made = await add_answered_round(account_db, AGREED, settings=SETTINGS)
    await _by_stand_in(before, account_db, made.case)
    task_id = made.case.task_id
    leader = await sign_in(client, account_db, "again@example.com", Role(task_id, "project_leader"))
    PublishSpy().install(monkeypatch)
    _requeue(worker)

    early = await send_publication(leader, task_id, official(1))

    # The other things that are missing are named as well; computing is one of them.
    codes = [
        each["code"] for each in assert_status(early, 400, "TASK_PUBLICATION_INVALID")["errors"]
    ]
    run_task(worker, (await round_state(account_db, made.case)).jobs[-1].id)
    late = await send_publication(leader, task_id, official(1))
    left = [each["code"] for each in late.json()["errors"] or []]
    assert set(codes) - set(left) == {"iaa_not_computed"}


async def test_nothing_happens_while_the_stand_in_is_on(
    before: LabelSuiteCelery, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 替身還開著時不重新排入."""
    cases, _ = await _old_rounds(before, account_db, 2)
    states = await _states(account_db, cases)
    spy = PublishSpy().install(monkeypatch)

    assert _requeue(before) == IaaRecomputeOutcome(queued=0, complete=True)

    assert (await _states(account_db, cases), spy.calls) == (states, [])


async def test_a_queue_takes_the_oldest_rounds_up_to_the_limit(
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 一次的上限與行程內執行, through the queue."""
    caplog.set_level(logging.INFO)
    cases, _ = await _old_rounds(before, account_db, 101)
    PublishSpy().install(monkeypatch)
    caplog.clear()

    worker.tasks[REQUEUE_STAND_IN_IAA_ROUNDS_TASK].apply(throw=True)

    newest, *others = await _states(account_db, cases)
    assert (newest.status, len(newest.jobs)) == ("done", 1)
    assert {state.status for state in others} == {"pending"}
    lines = iaa_lines(caplog)
    assert lines[-1] == "INFO iaaRecompute queued=100 complete=false"
    # A line per job: which job and what became of it, and nothing about its round.
    assert len(lines) == 101
    assert set(lines[:-1]) == {
        f"INFO iaaJob={state.jobs[-1].id} outcome=queued" for state in others
    }


async def test_in_process_one_round_is_computed_at_a_time(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """Scenario: 一次的上限與行程內執行, in process: the oldest first, on a SQLite file."""
    caplog.set_level(logging.INFO)
    async with lite_engine(tmp_path) as (engine, database):
        async with async_sessionmaker(engine, expire_on_commit=False)() as db:
            with worker_app(database, stand_in=True) as before:
                cases, _ = await _old_rounds(before, db, 2)
            with worker_app(database, eager=True) as app:
                task = app.tasks[REQUEUE_STAND_IN_IAA_ROUNDS_TASK]
                task.apply(throw=True)
                first = await _states(db, cases)
                task.apply(throw=True)
                second = await _states(db, cases)

    assert [state.result and state.result.algorithm_version for state in first] == [
        STAND_IN,
        "nominal-alpha/1",
    ]
    assert [state.status for state in second] == ["done", "done"]
    assert {state.result and state.result.algorithm_version for state in second} == {
        "nominal-alpha/1"
    }
    ends = [line for line in iaa_lines(caplog) if "iaaRecompute" in line]
    assert ends == [
        "INFO iaaRecompute queued=1 complete=false",
        "INFO iaaRecompute queued=1 complete=true",
    ]


async def test_a_queue_that_is_down_costs_one_round(
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 重新排入時送不進佇列."""
    caplog.set_level(logging.INFO)
    cases, _ = await _old_rounds(before, account_db, 3)
    kept = await _states(account_db, cases[:2])
    PublishSpy(error=BrokerUnavailable("CANARY-broker")).install(monkeypatch)
    caplog.clear()

    assert _requeue(worker) == IaaRecomputeOutcome(queued=0, complete=False)

    oldest = await round_state(account_db, cases[2])
    assert (oldest.status, oldest.result) == ("failed", None)
    job = oldest.jobs[-1]
    assert (job.key, job.status, job.failure_code) == ("iaa:2", "failed", "queue_unavailable")
    assert await _states(account_db, cases[:2]) == kept
    assert iaa_lines(caplog) == [
        f"WARNING iaaJob={job.id} outcome=queue_unavailable reason=queue_unavailable "
        "excType=kombu.exceptions.OperationalError"
    ]


async def test_a_job_that_cannot_be_failed_either_is_left_to_the_clean_up(
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """The queue and the database are gone at once: one line, and nothing else is begun."""
    caplog.set_level(logging.INFO)
    cases, _ = await _old_rounds(before, account_db, 2)
    PublishSpy(error=BrokerUnavailable()).install(monkeypatch)
    caplog.clear()

    with _refused(worker, "UPDATE submission"):
        assert _requeue(worker) == IaaRecomputeOutcome(queued=0, complete=False)

    newer, oldest = await _states(account_db, cases)
    assert (newer.status, len(newer.jobs)) == ("done", 1)
    assert (oldest.status, oldest.jobs[-1].status) == ("pending", "pending")
    assert iaa_lines(caplog) == [
        f"ERROR iaaJob={oldest.jobs[-1].id} outcome=queue_unavailable reason=not_recorded "
        "excType=sqlalchemy.exc.OperationalError"
    ]


@contextmanager
def _refused(app: LabelSuiteCelery, start: str) -> Iterator[None]:
    """Make the database refuse every statement that starts like this, as a lost connection."""

    def refuse(*args: Any) -> None:
        statement = str(args[2])
        if statement.lstrip().upper().startswith(start.upper()):
            raise OperationalError(statement, {}, Exception("CANARY-lost"))

    with worker_session(app):
        pass  # builds the engine
    engine = app.worker_database.engine
    assert engine is not None
    event.listen(engine, "before_cursor_execute", refuse)
    try:
        yield
    finally:
        event.remove(engine, "before_cursor_execute", refuse)


@pytest.mark.parametrize("start", ["DELETE", "INSERT INTO submission"])
async def test_a_round_that_cannot_be_written_stays_as_it_was(
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    start: str,
) -> None:
    cases, _ = await _old_rounds(before, account_db, 2)
    states = await _states(account_db, cases)
    spy = PublishSpy().install(monkeypatch)

    with _refused(worker, start):
        assert _requeue(worker) == IaaRecomputeOutcome(queued=0, complete=False)

    assert (await _states(account_db, cases), spy.calls) == (states, [])


async def test_no_transaction_is_open_when_the_message_is_sent(
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """In process the computation starts inside the sending and would wait for our own lock."""
    await _old_rounds(before, account_db, 2)
    open_: list[bool] = []

    class Watched(list[Any]):
        """Notes at every message whether the transaction is still open."""

        def append(self, call: Any) -> None:
            open_.append(db.in_transaction())
            super().append(call)

    with worker_session(worker) as db:
        PublishSpy(calls=Watched()).install(monkeypatch)
        IaaRecomputeService(db, worker, clock=lambda: NOW).run()

    assert open_ == [False, False]


async def test_a_round_that_got_a_real_result_meanwhile_is_left_alone(
    before: LabelSuiteCelery,
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The round moves and its result stays: then the move is undone as well."""
    [case], _ = await _old_rounds(before, account_db, 1)
    spy = PublishSpy().install(monkeypatch)
    state = await round_state(account_db, case)
    swap = update(TaskTrialIaaResult).values(algorithm_version="real/1")

    with _once_found(worker, swap):
        assert _requeue(worker) == IaaRecomputeOutcome(queued=0, complete=True)

    after = await round_state(account_db, case)
    assert (after.status, after.jobs, spy.calls) == (state.status, state.jobs, [])
    assert after.result is not None
    assert after.result.algorithm_version == "real/1"


@contextmanager
def _once_found(app: LabelSuiteCelery, change: Update) -> Iterator[None]:
    """Commit a change on another connection once the rounds were looked up."""
    with worker_session(app):
        pass  # builds the engine
    engine = app.worker_database.engine
    assert engine is not None
    done: list[bool] = []

    def after_rollback(_conn: Any) -> None:
        if not done:
            done.append(True)
            with engine.begin() as other:
                other.execute(change)

    event.listen(engine, "rollback", after_rollback)
    try:
        yield
    finally:
        event.remove(engine, "rollback", after_rollback)
    assert done == [True]
