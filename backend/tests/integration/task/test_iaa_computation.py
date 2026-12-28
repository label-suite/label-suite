"""Computing one round and moving its status (iaa-calculation-interface design D5, D6).

Spec ``iaa-calculation``; each test names its Scenario. The service runs on a worker
session against the test database, with a selector the test builds itself.
"""

from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.task.iaa_calculation import IaaOutcome, PermanentIaaError
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.models import (
    Submission,
    Task,
    TaskConfigVersion,
    TaskRun,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import IaaJobRepository
from app.modules.task.service import IaaComputationService, IaaRunOutcome
from app.modules.task.service.iaa_registry import IAA_CALCULATORS
from tests.conftest import make_test_database_settings
from tests.support.iaa import (
    REQUESTED,
    RoundCase,
    ScriptedCalculator,
    add_iaa_task,
    add_job,
    add_round,
    reason,
    round_state,
    scripted_selector,
    value,
    worker_app,
)

pytestmark = pytest.mark.integration

NOW = REQUESTED + timedelta(minutes=5)
STAND_IN = IaaCalculatorSelector(OUTPUT_TYPE_CATALOG, IAA_CALCULATORS, stand_in_enabled=True)

NOTHING_MORE = {"std": None, "annotator_count": None, "item_count": None, "targets": []}
"""What an entry holds of a calculator that says nothing beyond its value."""


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _case(db: AsyncSession, *outputs: str) -> RoundCase:
    task_id, member_id = await add_iaa_task(db, outputs=outputs)
    return await add_round(db, task_id, member_id)


def _run(app: LabelSuiteCelery, selector: IaaCalculatorSelector, job_id: Any) -> IaaRunOutcome:
    with worker_session(app) as db:
        return IaaComputationService(db, selector, clock=lambda: NOW).run(job_id, "message-1")


def _refused(app: LabelSuiteCelery, selector: IaaCalculatorSelector, job_id: Any) -> str:
    """Run a job that fails for good and fail it the way the Celery task does; return why."""
    with worker_session(app) as db:
        service = IaaComputationService(db, selector, clock=lambda: NOW)
        with pytest.raises(PermanentIaaError) as caught:
            service.run(job_id, "message-1")
    with worker_session(app) as db:
        assert service.on(db).fail(job_id, caught.value.reason) is True
    return caught.value.reason


async def test_a_value_and_an_uncomputable_output_are_both_computed(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 一種有數值、一種無法計算的回合是算完."""
    config = {
        "input_type": "single",
        "outputs": ["alpha", "beta"],
        "output_configs": {"alpha": {"allow_bypass": True}},
    }
    task_id, member_id = await add_iaa_task(account_db, outputs=("alpha", "beta"), config=config)
    case = await add_round(account_db, task_id, member_id)
    job_id = await add_job(account_db, case)
    calculator = ScriptedCalculator([value(0.82), reason("too_few_annotators")])

    outcome = _run(worker, scripted_selector(calculator, "alpha", "beta"), job_id)

    state = await round_state(account_db, case)
    assert outcome is IaaRunOutcome.DONE
    assert (state.status, state.job.status, state.job.failure_code) == ("done", "done", None)
    assert (state.job.celery_task_id, state.job.finished_at) == ("message-1", NOW)
    assert state.job.started_at is not None
    assert state.result is not None
    assert state.result.outputs == [
        {
            "output_key": "alpha",
            "status": "computed",
            "value": 0.82,
            "uncomputable_reason": None,
            "algorithm_version": "scripted/1",
            **NOTHING_MORE,
        },
        {
            "output_key": "beta",
            "status": "uncomputable",
            "value": None,
            "uncomputable_reason": "too_few_annotators",
            "algorithm_version": "scripted/1",
            **NOTHING_MORE,
        },
    ]
    assert (state.result.schema_version, state.result.algorithm_version) == (2, "scripted/1")
    assert len(state.result.input_digest) == 64
    assert state.result.computed_at == NOW
    assert [r.output_config for r in calculator.requests] == [{"allow_bypass": True}, {}]
    assert [r.config for r in calculator.requests] == [config, config]


async def test_an_output_type_outside_the_catalog_is_computed(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 平台名單以外的輸出類型也能算完."""
    case = await _case(account_db, "probe_output")
    job_id = await add_job(account_db, case)

    assert _run(worker, STAND_IN, job_id) is IaaRunOutcome.DONE

    result = (await round_state(account_db, case)).result
    assert result is not None
    assert [entry["output_key"] for entry in result.outputs] == ["probe_output"]


async def test_the_config_frozen_by_the_cycle_is_used(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 計算使用週期凍結的設定."""
    case = await _case(account_db, "multi_label", "free_text")
    job_id = await add_job(account_db, case)
    newer = TaskConfigVersion(
        task_id=case.task_id,
        version_no=2,
        config_payload={"input_type": "single", "outputs": ["single_label"]},
        content_digest="1" * 64,
    )
    account_db.add(newer)
    await account_db.flush()
    await account_db.execute(
        update(Task).where(Task.id == case.task_id).values(current_config_version_id=newer.id)
    )
    await account_db.commit()

    _run(worker, STAND_IN, job_id)

    result = (await round_state(account_db, case)).result
    assert result is not None
    assert [entry["output_key"] for entry in result.outputs] == ["multi_label", "free_text"]


async def test_the_stand_in_gives_no_value_and_names_itself(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 替身的結果沒有數值而且帶替身識別."""
    keys = tuple(OUTPUT_TYPE_CATALOG.keys())
    case = await _case(account_db, *keys)
    job_id = await add_job(account_db, case)

    _run(worker, STAND_IN, job_id)

    state = await round_state(account_db, case)
    assert state.status == "done"
    assert state.result is not None
    assert state.result.algorithm_version == "stand-in/1"
    assert state.result.outputs == [
        {
            "output_key": key,
            "status": "uncomputable",
            "value": None,
            "uncomputable_reason": "stand_in",
            "algorithm_version": "stand-in/1",
            **NOTHING_MORE,
        }
        for key in keys
    ]


async def test_the_stand_in_is_never_mixed_with_a_real_calculator(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 替身打開時不使用真正的算法."""
    case = await _case(account_db, "alpha", "beta")
    job_id = await add_job(account_db, case)
    calculator = ScriptedCalculator([value(0.9)])

    _run(worker, scripted_selector(calculator, "alpha", stand_in_enabled=True), job_id)

    result = (await round_state(account_db, case)).result
    assert result is not None
    assert {entry["uncomputable_reason"] for entry in result.outputs} == {"stand_in"}
    assert {entry["value"] for entry in result.outputs} == {None}
    assert calculator.requests == []


async def test_a_round_without_outputs_to_compute_is_done_with_an_empty_result(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    case = await _case(account_db)
    job_id = await add_job(account_db, case)

    assert _run(worker, STAND_IN, job_id) is IaaRunOutcome.DONE

    result = (await round_state(account_db, case)).result
    assert result is not None
    assert (result.algorithm_version, result.outputs) == ("none", [])


async def test_a_permanent_failure_keeps_no_partial_result(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 永久性失敗不重試也不留部分結果 (the service half)."""
    case = await _case(account_db, "alpha", "beta")
    job_id = await add_job(account_db, case)
    calculator = ScriptedCalculator([value(0.82), PermanentIaaError("unsupported_shape")])
    selector = scripted_selector(calculator, "alpha", "beta")

    assert _refused(worker, selector, job_id) == "unsupported_shape"

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("failed", "failed")
    assert state.job.failure_code == "unsupported_shape"
    assert state.result is None


async def test_a_job_whose_run_has_no_trial_round_is_unavailable(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 執行時查不到試標回合 (the service half)."""
    case = await _case(account_db, "single_label")
    job_id = await add_job(account_db, case)
    await account_db.execute(
        update(TaskRun).where(TaskRun.id == case.run_id).values(trial_round_id=None)
    )
    await account_db.commit()

    assert _refused(worker, STAND_IN, job_id) == "round_unavailable"

    state = await round_state(account_db, case)
    assert (state.status, state.job.status) == ("pending", "failed")
    assert state.job.failure_code == "round_unavailable"


@pytest.mark.parametrize("from_status", ["pending", "running"])
async def test_a_job_fails_from_waiting_and_from_running(
    worker: LabelSuiteCelery, account_db: AsyncSession, from_status: str
) -> None:
    case = await _case(account_db, "single_label")
    job_id = await add_job(account_db, case, status=from_status)

    with worker_session(worker) as db:
        assert IaaComputationService(db, STAND_IN, clock=lambda: NOW).fail(job_id, "overdue")

    state = await round_state(account_db, case)
    assert (state.status, state.job.status, state.job.finished_at) == ("failed", "failed", NOW)


async def test_an_attempt_that_ended_meanwhile_overwrites_nothing(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 過期的嘗試不覆蓋目前狀態."""
    case = await _case(account_db, "alpha")
    first = await add_job(account_db, case)
    second: list[Any] = []

    def overtaken(db: Session) -> IaaOutcome:
        """The clean-up fails the first job and a retry queues the second, on their own."""
        with worker_session(worker) as other:
            assert IaaJobRepository(other).fail_job(first, ("running",), "overdue", NOW)
            other.commit()
        with worker_session(worker) as other:
            run = other.get_one(Submission, first)
            job = Submission(
                task_id=run.task_id,
                task_run_id=run.task_run_id,
                submitted_by_membership_id=run.submitted_by_membership_id,
                idempotency_key="iaa:2",
                request_digest="0" * 64,
            )
            other.add(job)
            other.execute(
                update(TaskTrialRound)
                .where(TaskTrialRound.id == case.trial_round_id)
                .values(iaa_computation_status="pending")
            )
            other.commit()
            second.append(job.id)
        return value(0.1)

    selector = scripted_selector(ScriptedCalculator([overtaken, value(0.7)]), "alpha")

    assert _run(worker, selector, first) is IaaRunOutcome.STALE

    state = await round_state(account_db, case)
    assert [(job.status, job.failure_code) for job in state.jobs] == [
        ("failed", "overdue"),
        ("pending", None),
    ]
    assert (state.status, state.result) == ("pending", None)
    with worker_session(worker) as db:
        assert IaaComputationService(db, selector).fail(first, "internal_error") is False
    assert (await round_state(account_db, case)) == state

    assert _run(worker, selector, second[0]) is IaaRunOutcome.DONE

    state = await round_state(account_db, case)
    assert state.result is not None
    assert (state.status, state.result.outputs[0]["value"]) == ("done", 0.7)
    assert state.jobs[0].failure_code == "overdue"


async def test_a_message_delivered_twice_computes_once(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 同一則訊息送達兩次."""
    case = await _case(account_db, "alpha")
    job_id = await add_job(account_db, case)
    calculator = ScriptedCalculator([value(0.82), value(0.11)])
    selector = scripted_selector(calculator, "alpha")
    assert _run(worker, selector, job_id) is IaaRunOutcome.DONE
    before = await round_state(account_db, case)

    assert _run(worker, selector, job_id) is IaaRunOutcome.STALE

    assert await round_state(account_db, case) == before
    assert len(calculator.requests) == 1


def _watch(db: Session, log: list[str]) -> None:
    """Append ``begin``, ``before commit``, ``commit`` and ``rollback`` as the session has them."""
    for name, label in (
        ("after_begin", "begin"),
        ("before_commit", "before commit"),
        ("after_commit", "commit"),
        ("after_rollback", "rollback"),
    ):
        event.listen(db, name, lambda *_, label=label: log.append(label))


async def test_no_transaction_is_open_while_computing_or_when_completing_begins(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Design D6: one rollback before the loop and one after it, seen from both ends."""
    case = await _case(account_db, "alpha")
    job_id = await add_job(account_db, case)
    log: list[str] = []

    def querying(db: Session) -> IaaOutcome:
        log.append("enter calculator, open" if db.in_transaction() else "enter calculator")
        db.scalar(select(Submission.status).where(Submission.id == job_id))
        assert db.in_transaction()
        return value(0.5)

    selector = scripted_selector(ScriptedCalculator([querying]), "alpha")
    with worker_session(worker) as db:
        _watch(db, log)
        outcome = IaaComputationService(db, selector, clock=lambda: NOW).run(job_id, "message-1")

    assert outcome is IaaRunOutcome.DONE
    assert log == [
        # the job starts and commits, then the round is read and its transaction is closed
        "begin",
        "before commit",
        "commit",
        "begin",
        "rollback",
        # no transaction while entering the calculator; its own queries end with a rollback
        "enter calculator",
        "begin",
        "rollback",
        # the final writes open a new transaction, which the one commit ends
        "begin",
        "before commit",
        "commit",
    ]


async def test_another_connection_never_sees_half_of_the_completion(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 試標完成時排入計算，結果與算完同時生效 (what another connection sees)."""
    case = await _case(account_db, "alpha")
    job_id = await add_job(account_db, case)
    seen: list[tuple[str, bool]] = []

    def look() -> None:
        with worker_session(worker) as other:
            status = other.scalar(
                select(TaskTrialRound.iaa_computation_status).where(
                    TaskTrialRound.id == case.trial_round_id
                )
            )
            assert status is not None
            seen.append((status, other.get(TaskTrialIaaResult, case.trial_round_id) is not None))

    selector = scripted_selector(ScriptedCalculator([value(0.5)]), "alpha")
    with worker_session(worker) as db:
        # The last look is taken when the writes are in the transaction and not yet committed.
        event.listen(db, "before_commit", lambda *_: look())
        IaaComputationService(db, selector, clock=lambda: NOW).run(job_id, "message-1")
    look()

    assert seen[-2:] == [("pending", False), ("done", True)]
