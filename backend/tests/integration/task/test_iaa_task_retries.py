"""The IAA task against the test database: failures and retries (design D8, D11).

Spec ``iaa-calculation``; each test names its Scenario. Messages run in this process, on a
worker app whose settings are not eager. The two cases where a retry cannot be queued run
the task outside Celery's in-process mode and make the publish itself fail, so Celery turns
that into ``Reject`` on its own.
"""

import logging
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
from celery.exceptions import Retry
from kombu.exceptions import OperationalError as BrokerUnavailable
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.iaa_calculation import (
    COMPUTE_ROUND_IAA_TASK,
    PermanentIaaError,
    TransientIaaError,
)
from app.modules.task.models import Submission, TaskRun, TaskTrialIaaResult, TaskTrialRound
from tests.conftest import TEST_DATABASE_URL, make_test_database_settings
from tests.integration.conftest import CLOSED_LOCAL_PORT
from tests.support.annotation_work import WorkRun, add_record, add_slot
from tests.support.iaa import (
    RoundCase,
    add_iaa_task,
    add_job,
    add_round,
    iaa_lines,
    replace_worker_database,
    retry_delays,
    round_state,
    run_task,
    unreachable_database,
    use_calculator,
    value,
    worker_app,
)
from tests.support.mail import PublishSpy

pytestmark = pytest.mark.integration

BUSY = TransientIaaError("source_busy")


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _queued(db: AsyncSession, *outputs: str) -> tuple[RoundCase, uuid.UUID]:
    task_id, member_id = await add_iaa_task(db, outputs=outputs or ("single_label",))
    case = await add_round(db, task_id, member_id)
    return case, await add_job(db, case)


def _snapshot(app: LabelSuiteCelery, case: RoundCase, job_id: uuid.UUID) -> tuple[Any, ...]:
    with worker_session(app) as db:
        job = db.get_one(Submission, job_id)
        trial_round = db.get_one(TaskTrialRound, case.trial_round_id)
        result = db.get(TaskTrialIaaResult, case.trial_round_id)
        return job.status, trial_round.iaa_computation_status, result


async def test_transient_failures_retry_three_times_and_then_fail(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 暫時性失敗自動重試，用盡後記為算失敗."""
    caplog.set_level(logging.INFO)
    case, job_id = await _queued(account_db)
    calculator = use_calculator(monkeypatch, BUSY)
    between: list[tuple[Any, ...]] = []

    with retry_delays(lambda: between.append(_snapshot(worker, case, job_id))) as delays:
        run_task(worker, job_id)

    assert len(calculator.requests) == 4
    assert delays == [60, 180, 540]
    assert between == [("running", "pending", None)] * 3
    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("failed", "failed")
    assert (state.job.failure_code, state.result) == ("retries_exhausted", None)
    lines = iaa_lines(caplog)
    assert [line.split(" excType")[0] for line in lines] == [
        *(
            f"WARNING iaaJob={job_id} outcome=retry attempt={n} reason=source_busy"
            for n in (1, 2, 3)
        ),
        f"ERROR iaaJob={job_id} outcome=failed attempt=4 reason=retries_exhausted",
    ]


async def test_a_retry_that_succeeds_ends_computed(
    worker: LabelSuiteCelery, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 重試成功後是算完."""
    case, job_id = await _queued(account_db)
    use_calculator(monkeypatch, BUSY, value(0.82))

    with retry_delays() as delays:
        run_task(worker, job_id)

    state = await round_state(account_db, case)
    assert delays == [60]
    assert (state.status, state.job.status, state.job.failure_code) == ("done", "done", None)
    assert state.result is not None
    assert [entry["value"] for entry in state.result.outputs] == [0.82]


async def test_a_permanent_failure_is_not_retried(
    worker: LabelSuiteCelery, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 永久性失敗不重試也不留部分結果."""
    case, job_id = await _queued(account_db, "alpha", "beta")
    use_calculator(
        monkeypatch, value(0.82), PermanentIaaError("unsupported_shape"), keys=("alpha", "beta")
    )

    with retry_delays() as delays:
        run_task(worker, job_id)

    state = await round_state(account_db, case)
    assert delays == []
    assert (state.status, state.job.status) == ("failed", "failed")
    assert (state.job.failure_code, state.result) == ("unsupported_shape", None)


async def test_without_a_calculator_or_the_stand_in_the_round_fails_at_once(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 沒有可用的算法時記為算失敗; the shipped selector, nothing replaced."""
    case, job_id = await _queued(account_db, "probe_output")

    with retry_delays() as delays:
        run_task(worker, job_id)

    state = await round_state(account_db, case)
    assert delays == []
    assert (state.status, state.job.failure_code) == ("failed", "calculator_unavailable")
    assert state.result is None


async def test_a_job_without_a_round_fails_alone(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 執行時查不到試標回合."""
    case, job_id = await _queued(account_db)
    await account_db.execute(
        update(TaskRun).where(TaskRun.id == case.run_id).values(trial_round_id=None)
    )
    await account_db.commit()

    run_task(worker, job_id)

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("pending", "failed")
    assert state.job.failure_code == "round_unavailable"


async def test_an_unexpected_error_records_only_a_code_and_logs_only_its_type(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 沒有預期的錯誤只記代碼."""
    caplog.set_level(logging.DEBUG)
    case, job_id = await _queued(account_db)
    use_calculator(monkeypatch, LookupError("CANARY-answer-text"))

    run_task(worker, job_id)

    state = await round_state(account_db, case)
    assert (state.status, state.job.failure_code) == ("failed", "internal_error")
    assert iaa_lines(caplog) == [
        f"ERROR iaaJob={job_id} outcome=failed attempt=1 reason=internal_error "
        "excType=builtins.LookupError"
    ]
    assert "CANARY-answer-text" not in caplog.text


async def test_a_message_delivered_again_after_the_end_is_stale(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 同一則訊息送達兩次."""
    case, job_id = await _queued(account_db)
    calculator = use_calculator(monkeypatch, value(0.82))
    run_task(worker, job_id)
    before = await round_state(account_db, case)
    caplog.set_level(logging.INFO)

    run_task(worker, job_id)

    assert await round_state(account_db, case) == before
    assert len(calculator.requests) == 1
    assert iaa_lines(caplog) == [f"INFO iaaJob={job_id} outcome=stale attempt=1"]


async def test_a_failure_of_an_attempt_that_ended_meanwhile_is_stale(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 過期的嘗試不覆蓋目前狀態 (the late attempt fails instead of finishing)."""
    caplog.set_level(logging.INFO)
    case, job_id = await _queued(account_db)

    def overtaken(_: Any) -> Any:
        with worker_session(worker) as other:
            other.execute(
                update(Submission)
                .where(Submission.id == job_id)
                .values(status="failed", failure_code="overdue", finished_at=Submission.created_at)
            )
            other.commit()
        raise PermanentIaaError("unsupported_shape")

    use_calculator(monkeypatch, overtaken)

    run_task(worker, job_id)

    assert (await round_state(account_db, case)).job.failure_code == "overdue"
    assert iaa_lines(caplog) == [f"INFO iaaJob={job_id} outcome=stale attempt=1"]


async def test_no_line_holds_the_answers_the_config_a_value_or_a_member(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 執行紀錄不含作答與數值."""
    caplog.set_level(logging.DEBUG)
    config = {
        "input_type": "single",
        "outputs": ["alpha"],
        "output_configs": {"alpha": {"label_options": [{"name": "CANARY-label"}]}},
    }
    task_id, member_id = await add_iaa_task(account_db, outputs=("alpha",), config=config)
    use_calculator(
        monkeypatch,
        value(0.8231),
        BUSY,
        value(0.8231),
        PermanentIaaError("unsupported_shape"),
        keys=("alpha",),
    )
    jobs = []
    for closed in (True, True, False):  # computed, retried then computed, failed
        case = await add_round(account_db, task_id, member_id, closed=closed)
        run = await account_db.get_one(TaskRun, case.run_id)
        work = WorkRun(task_id=task_id, cycle_id=run.task_run_cycle_id, run_id=run.id)
        slot = await add_slot(account_db, work, member_id)
        await add_record(account_db, work, slot, member_id, "submitted", answer="CANARY-answer")
        jobs.append(await add_job(account_db, case))
    # The fixtures' own SQL is not what a worker writes.
    caplog.clear()

    for job_id in jobs:
        run_task(worker, job_id)

    lines = iaa_lines(caplog)
    assert [line.split("outcome=")[1].split(" ")[0] for line in lines] == [
        "done",
        "retry",
        "done",
        "failed",
    ]
    assert all(any(str(job_id) in line for line in lines) for job_id in jobs)
    for word in ("CANARY-", "0.8231", str(member_id), member_id.hex, str(task_id), task_id.hex):
        assert word not in caplog.text, word


def _run_as_a_worker(app: LabelSuiteCelery, job_id: uuid.UUID) -> None:
    """Run the message as a real worker does, not in-process, so a retry is published."""
    task = app.tasks[COMPUTE_ROUND_IAA_TASK]
    task.push_request(
        id=str(job_id),
        args=[str(job_id)],
        kwargs={},
        retries=0,
        called_directly=False,
        delivery_info={"exchange": "", "routing_key": "scoring"},
        is_eager=False,
    )
    try:
        task.run(str(job_id))
    finally:
        task.pop_request()


async def test_a_retry_the_queue_refuses_fails_the_round_at_once(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 自動重試送不進佇列時立即記為算失敗."""
    caplog.set_level(logging.INFO)
    case, job_id = await _queued(account_db)
    calculator = use_calculator(monkeypatch, BUSY, value(0.82))
    PublishSpy(error=BrokerUnavailable("CANARY-broker")).install(monkeypatch)

    _run_as_a_worker(worker, job_id)

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("failed", "failed")
    assert (state.job.failure_code, state.result) == ("queue_unavailable", None)
    assert iaa_lines(caplog) == [
        f"ERROR iaaJob={job_id} outcome=queue_unavailable attempt=1 reason=queue_unavailable "
        "excType=kombu.exceptions.OperationalError"
    ]
    assert "CANARY-broker" not in caplog.text

    # The message had reached the queue after all.
    run_task(worker, job_id, retries=1)

    assert await round_state(account_db, case) == state
    assert len(calculator.requests) == 1
    assert iaa_lines(caplog)[-1] == f"INFO iaaJob={job_id} outcome=stale attempt=2"


async def test_a_retry_the_queue_takes_is_sent_to_scoring_with_the_same_id(
    worker: LabelSuiteCelery, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, job_id = await _queued(account_db)
    use_calculator(monkeypatch, BUSY)
    spy = PublishSpy().install(monkeypatch)

    with pytest.raises(Retry):
        _run_as_a_worker(worker, job_id)

    [(body, options)] = spy.calls
    assert (options["routing_key"], options["headers"]["id"]) == ("scoring", str(job_id))
    assert (list(body[0]), body[1], options["headers"]["retries"]) == ([str(job_id)], {}, 1)


async def test_a_refused_retry_with_the_database_down_too_leaves_the_job_running(
    worker: LabelSuiteCelery,
    account_db: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    tmp_path: Path,
) -> None:
    """Scenario: 自動重試送不進佇列且資料庫也不能用."""
    caplog.set_level(logging.INFO)
    case, job_id = await _queued(account_db)
    port = None if TEST_DATABASE_URL is None else CLOSED_LOCAL_PORT
    replaced = []

    def calculate_then_lose_the_database(_: Any) -> Any:
        replaced.append(
            replace_worker_database(worker, unreachable_database(tmp_path, postgres_port=port))
        )
        raise BUSY

    use_calculator(monkeypatch, calculate_then_lose_the_database)
    PublishSpy(error=BrokerUnavailable("CANARY-broker")).install(monkeypatch)

    try:
        _run_as_a_worker(worker, job_id)
    finally:
        replaced[0].dispose()

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("pending", "running")
    assert iaa_lines(caplog) == [
        f"ERROR iaaJob={job_id} outcome=queue_unavailable attempt=1 reason=not_recorded "
        "excType=sqlalchemy.exc.OperationalError"
    ]
    assert "CANARY" not in caplog.text
