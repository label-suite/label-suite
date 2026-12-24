"""The IAA Celery task without a database (iaa-calculation-interface design D8).

A stand-in repository answers for the database, so only the task, the service's reading of
an error and Celery's own retry run here. Retry delays come from Celery's ``task_retry``
signal instead of waiting.
"""

import logging
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import pytest
from celery import Celery
from celery.exceptions import SoftTimeLimitExceeded
from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery
from app.core.config import DatabaseSettings
from app.modules.task import tasks
from app.modules.task.iaa_calculation import COMPUTE_ROUND_IAA_TASK, IaaRound
from app.modules.task.repository import IaaJobContext
from app.modules.task.service import IaaOverdueOutcome, IaaRecomputeOutcome, iaa_computation
from tests.support.iaa import iaa_lines, retry_delays, run_task, use_calculator, value, worker_app

JOB = uuid.uuid4()
BEGAN = datetime(2026, 12, 24, 8, 0, tzinfo=UTC)
CONTEXT = IaaJobContext(
    submission_id=JOB,
    round=IaaRound(uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), uuid.uuid4()),
    config_payload={"outputs": ["single_label"]},
)


class _Jobs:
    """A repository whose job may always run; it records the failures it is asked for."""

    failures: list[str] = []

    def __init__(self, session: Session) -> None:
        pass

    def start(self, *_: Any, **__: Any) -> datetime:
        return BEGAN

    def is_held(self, *_: Any) -> bool:
        return True

    def context(self, *_: Any) -> IaaJobContext:
        return CONTEXT

    def complete(self, *_: Any, **__: Any) -> bool:
        return True

    def fail_attempt(self, _job: uuid.UUID, started_at: Any, code: str, _at: Any) -> bool:
        assert started_at == BEGAN
        self.failures.append(code)
        return True


@pytest.fixture
def app(tmp_path: Any, monkeypatch: pytest.MonkeyPatch) -> Iterator[LabelSuiteCelery]:
    monkeypatch.setattr(iaa_computation, "IaaJobRepository", _Jobs)
    monkeypatch.setattr(iaa_computation, "IaaAttemptRepository", _Jobs)
    monkeypatch.setattr(_Jobs, "failures", [])
    with worker_app(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "x.db")) as built:
        yield built


class _Busy(Exception):
    sqlite_errorcode = 5


def test_the_task_has_a_fixed_name_keeps_no_result_and_is_bounded(app: LabelSuiteCelery) -> None:
    task = app.tasks[COMPUTE_ROUND_IAA_TASK]

    assert task.name == "app.modules.task.tasks.compute_round_iaa"
    assert task.ignore_result is True
    assert (task.soft_time_limit, task.time_limit) == (270, 300)
    assert (task.max_retries, tasks.RETRY_COUNTDOWNS) == (3, (60, 180, 540))


@pytest.mark.parametrize(
    ("error", "reason"),
    [
        (OperationalError("SELECT", {}, Exception("CANARY-gone")), "database_unavailable"),
        (InterfaceError("SELECT", {}, Exception("CANARY-gone")), "database_unavailable"),
        (OperationalError("UPDATE", {}, _Busy("CANARY-busy")), "write_conflict"),
        (SoftTimeLimitExceeded(), "time_limit"),
    ],
)
def test_a_lost_connection_a_write_conflict_and_the_soft_limit_retry_after_60_seconds(
    app: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    error: Exception,
    reason: str,
) -> None:
    """Scenario: 資料庫暫時不能寫入與軟上限到達時會重試."""
    caplog.set_level(logging.INFO)
    use_calculator(monkeypatch, error, value(0.5))

    with retry_delays() as delays:
        run_task(app, JOB)

    assert delays == [60]
    exc_type = f"{type(error).__module__}.{type(error).__qualname__}"
    assert iaa_lines(caplog) == [
        f"WARNING iaaJob={JOB} outcome=retry attempt=1 reason={reason} excType={exc_type}",
        f"INFO iaaJob={JOB} outcome=done attempt=2",
    ]
    assert _Jobs.failures == []
    assert "CANARY" not in caplog.text


def test_an_app_without_settings_is_an_assembly_error() -> None:
    foreign = Celery("foreign", set_as_current=False)

    result = foreign.tasks[COMPUTE_ROUND_IAA_TASK].apply(args=(str(JOB),))

    assert isinstance(result.result, RuntimeError)


@pytest.mark.parametrize(
    ("outcome", "line"),
    [
        (IaaOverdueOutcome(failed=0, complete=True), "iaaOverdue failed=0 complete=true"),
        (IaaOverdueOutcome(failed=500, complete=False), "iaaOverdue failed=500 complete=false"),
    ],
)
def test_the_daily_clean_up_keeps_no_result_never_retries_and_logs_two_counts(
    app: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    outcome: IaaOverdueOutcome,
    line: str,
) -> None:
    caplog.set_level(logging.INFO)
    monkeypatch.setattr(tasks.IaaOverdueService, "run", lambda self: outcome)
    task = app.tasks[tasks.FAIL_OVERDUE_IAA_JOBS_TASK]

    task.apply(throw=True)

    assert task.name == "app.modules.task.tasks.fail_overdue_iaa_jobs"
    assert (task.ignore_result, task.max_retries) == (True, 0)
    assert iaa_lines(caplog) == [f"INFO {line}"]


@pytest.mark.parametrize(
    ("outcome", "line"),
    [
        (IaaRecomputeOutcome(queued=0, complete=True), "iaaRecompute queued=0 complete=true"),
        (IaaRecomputeOutcome(queued=100, complete=False), "iaaRecompute queued=100 complete=false"),
    ],
)
def test_requeuing_the_stand_in_keeps_no_result_never_retries_and_logs_two_counts(
    app: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    outcome: IaaRecomputeOutcome,
    line: str,
) -> None:
    caplog.set_level(logging.INFO)
    monkeypatch.setattr(tasks.IaaRecomputeService, "run", lambda self: outcome)
    task = app.tasks[tasks.REQUEUE_STAND_IN_IAA_ROUNDS_TASK]

    task.apply(throw=True)

    assert task.name == "app.modules.task.tasks.requeue_stand_in_iaa_rounds"
    assert (task.ignore_result, task.max_retries) == (True, 0)
    assert iaa_lines(caplog) == [f"INFO {line}"]
