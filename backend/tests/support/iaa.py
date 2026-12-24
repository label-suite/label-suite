"""Trial rounds, jobs and calculators for the IAA tests (iaa-calculation-interface design D11).

Finishing a dry run (#1147) and a real algorithm (#784) do not exist yet, so these helpers
write an ended round and its jobs the way the first will, and ``ScriptedCalculator`` stands
in for the second: it returns a value, a reason or an error per call without changing the
stand-in. Every read starts from a fresh transaction, so it sees what other connections
committed. The answers are made up and hold no ground truth (Hard Rule 6).
"""

import uuid
from collections.abc import AsyncIterator, Callable, Iterator, Sequence
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from celery import Celery, signals
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, create_celery_app
from app.core.config import DatabaseSettings, WorkerSettings
from app.core.db import create_engine
from app.core.worker_db import WorkerDatabase
from app.modules.task import tasks as task_tasks
from app.modules.task.iaa_calculation import (
    COMPUTE_ROUND_IAA_TASK,
    IaaOutcome,
    IaaRequest,
    attempt_key,
)
from app.modules.task.iaa_calculators import IaaCalculatorSelector
from app.modules.task.models import (
    Submission,
    Task,
    TaskRun,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from app.modules.task.output_types import OutputTypeCatalog
from tests.conftest import run_alembic
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_work import add_run
from tests.support.mail import CLOSED_PORT_REDIS_URL
from tests.support.output_entries import LABELS_ANSWER

__all__ = [
    "ENDED",
    "IAA_LOGGER",
    "REQUESTED",
    "JobState",
    "ResultState",
    "RoundCase",
    "RoundState",
    "ScriptedCalculator",
    "add_iaa_task",
    "add_job",
    "add_round",
    "iaa_lines",
    "lite_engine",
    "reason",
    "replace_worker_database",
    "retry_delays",
    "round_state",
    "run_task",
    "scripted_selector",
    "task_status",
    "unreachable_database",
    "use_calculator",
    "value",
    "worker_app",
]

ENDED = datetime(2026, 12, 20, 8, 0, tzinfo=UTC)
"""When a prepared round ended."""

REQUESTED = datetime(2026, 12, 20, 8, 1, tzinfo=UTC)
"""When a prepared job was created."""

IAA_LOGGER = "app.modules.task.iaa"

_DIGEST = "0" * 64


@dataclass(frozen=True)
class RoundCase:
    """One prepared trial round, its dry run and the member who triggers its jobs."""

    task_id: uuid.UUID
    trial_round_id: uuid.UUID
    run_id: uuid.UUID
    membership_id: uuid.UUID


@dataclass(frozen=True)
class JobState:
    """What a test asserts about one stored job."""

    id: uuid.UUID
    key: str
    status: str
    failure_code: str | None
    membership_id: uuid.UUID
    celery_task_id: str | None
    started_at: datetime | None
    finished_at: datetime | None


@dataclass(frozen=True)
class ResultState:
    """What a test asserts about a round's stored result."""

    schema_version: int
    algorithm_version: str
    input_digest: str
    payload: dict[str, Any]
    computed_at: datetime

    @property
    def outputs(self) -> list[dict[str, Any]]:
        """The entries of the payload, one per output type."""
        return list(self.payload["per_output"])


@dataclass(frozen=True)
class RoundState:
    """A round as committed now: its status, its jobs by creation and its result."""

    status: str
    jobs: tuple[JobState, ...]
    result: ResultState | None

    @property
    def job(self) -> JobState:
        """The only job; fails when there is not exactly one."""
        (only,) = self.jobs
        return only


async def add_iaa_task(
    db: AsyncSession,
    *,
    outputs: Sequence[str] = ("single_label",),
    email: str = "leader@example.com",
    config: dict[str, Any] | None = None,
    status: Any = "waiting_iaa_confirmation",
) -> tuple[uuid.UUID, uuid.UUID]:
    """Write a task with its leader; return the task and the leader's membership."""
    user = await add_user(db, email=email, plain=None)
    task = await add_task(db, created_by=user.id, outputs=outputs, config=config, status=status)
    member = await add_membership(db, task_id=task.id, user_id=user.id, task_role="project_leader")
    return task.id, member.id


async def add_round(
    db: AsyncSession,
    task_id: uuid.UUID,
    membership_id: uuid.UUID,
    *,
    ended_at: datetime | None = ENDED,
    status: str = "pending",
    closed: bool = False,
) -> RoundCase:
    """Write a cycle with one round and its dry run; ``ended_at=None`` leaves it running."""
    run = await add_run(db, task_id, closed=closed)
    round_id = await db.scalar(select(TaskRun.trial_round_id).where(TaskRun.id == run.run_id))
    assert round_id is not None
    await db.execute(
        update(TaskTrialRound)
        .where(TaskTrialRound.id == round_id)
        .values(completed_at=ended_at, iaa_computation_status=status)
    )
    await db.commit()
    return RoundCase(task_id, round_id, run.run_id, membership_id)


async def add_job(
    db: AsyncSession,
    case: RoundCase,
    *,
    status: str = "pending",
    attempt: int = 1,
    created_at: datetime = REQUESTED,
    failure_code: str | None = None,
) -> uuid.UUID:
    """Write one job of the round's dry run, as if requested at ``created_at``."""
    job = Submission(
        id=uuid.uuid4(),
        task_id=case.task_id,
        task_run_id=case.run_id,
        submitted_by_membership_id=case.membership_id,
        idempotency_key=attempt_key(attempt),
        request_digest=_DIGEST,
        status=status,
        failure_code=failure_code,
        created_at=created_at,
        started_at=None if status == "pending" else created_at,
        finished_at=created_at if status in ("done", "failed") else None,
    )
    db.add(job)
    await db.commit()
    return job.id


async def round_state(db: AsyncSession, case: RoundCase) -> RoundState:
    """Return the round, its jobs and its result as committed now."""
    await db.rollback()
    db.expire_all()
    status = await db.scalar(
        select(TaskTrialRound.iaa_computation_status).where(
            TaskTrialRound.id == case.trial_round_id
        )
    )
    assert status is not None
    jobs = await db.scalars(
        select(Submission)
        .where(Submission.task_run_id == case.run_id)
        .order_by(Submission.idempotency_key)
    )
    stored = await db.get(TaskTrialIaaResult, case.trial_round_id)
    state = RoundState(
        status=status,
        jobs=tuple(
            JobState(
                id=job.id,
                key=job.idempotency_key,
                status=job.status,
                failure_code=job.failure_code,
                membership_id=job.submitted_by_membership_id,
                celery_task_id=job.celery_task_id,
                started_at=job.started_at,
                finished_at=job.finished_at,
            )
            for job in jobs
        ),
        result=None
        if stored is None
        else ResultState(
            schema_version=stored.result_schema_version,
            algorithm_version=stored.algorithm_version,
            input_digest=stored.input_digest,
            payload=dict(stored.result_payload),
            computed_at=stored.computed_at,
        ),
    )
    await db.rollback()
    return state


async def task_status(db: AsyncSession, task_id: uuid.UUID) -> str:
    """Return the task's status as committed now."""
    await db.rollback()
    status = await db.scalar(select(Task.status).where(Task.id == task_id))
    await db.rollback()
    assert status is not None
    return status


def value(number: float) -> IaaOutcome:
    """Return a computed outcome."""
    return IaaOutcome(value=number, uncomputable_reason=None, input_digest="a" * 64)


def reason(code: str) -> IaaOutcome:
    """Return a "cannot be computed" outcome."""
    return IaaOutcome(value=None, uncomputable_reason=code, input_digest="b" * 64)


Step = IaaOutcome | Exception | Callable[[Session], IaaOutcome]
"""An outcome to return, an error to raise, or a function called with the worker's session."""


@dataclass
class ScriptedCalculator:
    """An implementation that plays ``steps`` one per call and then repeats the last one."""

    steps: Sequence[Step]
    algorithm_version: str = "scripted/1"
    requests: list[IaaRequest] = field(default_factory=list)

    def calculate(self, db: Session, request: IaaRequest) -> IaaOutcome:
        """Play the next step."""
        step = self.steps[min(len(self.requests), len(self.steps) - 1)]
        self.requests.append(request)
        if isinstance(step, Exception):
            raise step
        return step if isinstance(step, IaaOutcome) else step(db)


def scripted_selector(
    calculator: ScriptedCalculator, *keys: str, stand_in_enabled: bool = False
) -> IaaCalculatorSelector:
    """Return a selector whose catalog names ``calculator`` for each of ``keys``."""
    catalog = OutputTypeCatalog.from_entries(
        [
            {
                "key": key,
                "group": "single",
                "name": {"zh-TW": "名稱", "en": "Name"},
                "iaa_metric": {"name": {"zh-TW": "指標", "en": "Metric"}},
                **LABELS_ANSWER,
                "iaa_calculator": "scripted",
            }
            for key in keys
        ]
    )
    return IaaCalculatorSelector(
        catalog, {"scripted": calculator}, stand_in_enabled=stand_in_enabled
    )


def use_calculator(
    monkeypatch: pytest.MonkeyPatch, *steps: Step, keys: Sequence[str] = ("single_label",)
) -> ScriptedCalculator:
    """Make the Celery task compute ``keys`` with a scripted calculator; return it."""
    calculator = ScriptedCalculator(steps)
    selector = scripted_selector(calculator, *keys)
    monkeypatch.setattr(task_tasks, "selector_for", lambda settings: selector)
    return calculator


@contextmanager
def worker_app(
    database: DatabaseSettings,
    *,
    eager: bool = False,
    stand_in: bool = False,
    redis_url: str = CLOSED_PORT_REDIS_URL,
) -> Iterator[LabelSuiteCelery]:
    """Yield the platform's Celery app on ``database`` and release its connections after.

    The stand-in switch is set past ``WorkerSettings``' own check, which refuses it on the
    PostgreSQL tier, so the stand-in's behaviour can be tested on both databases.
    """
    settings = WorkerSettings(
        database_url=database.database_url,
        sqlite_path=database.sqlite_path,
        redis_url=redis_url,
        resend_api_key=None,
        mail_from=None,
        resend_api_base_url=None,
        celery_task_always_eager=eager,
        iaa_stand_in_enabled=False,
        log_level="INFO",
    ).model_copy(update={"iaa_stand_in_enabled": stand_in})
    app = create_celery_app(settings)
    try:
        yield app
    finally:
        app.worker_database.dispose()


def run_task(
    app: Celery, job_id: uuid.UUID, *, retries: int = 0, message_id: str | None = None
) -> None:
    """Run the job's message in this process, as a worker would after taking it."""
    app.tasks[COMPUTE_ROUND_IAA_TASK].apply(
        args=(str(job_id),), task_id=message_id or str(job_id), retries=retries
    )


@contextmanager
def retry_delays(on_retry: Callable[[], None] | None = None) -> Iterator[list[float]]:
    """Collect the seconds of every Celery retry; ``on_retry`` runs between two attempts."""
    delays: list[float] = []

    def record(reason: Any = None, **_: Any) -> None:
        delays.append(reason.when)
        if on_retry is not None:
            on_retry()

    signals.task_retry.connect(record, weak=False)
    try:
        yield delays
    finally:
        signals.task_retry.disconnect(record)


def iaa_lines(caplog: pytest.LogCaptureFixture) -> list[str]:
    """Return the level and message of every IAA log line so far."""
    return [f"{r.levelname} {r.getMessage()}" for r in caplog.records if r.name == IAA_LOGGER]


def unreachable_database(path: Path, *, postgres_port: int | None) -> DatabaseSettings:
    """Return settings whose every connection really fails.

    Args:
        path: An existing directory; the SQLite tier cannot open it as a file.
        postgres_port: A closed local port for the PostgreSQL tier; ``None`` for SQLite.
    """
    if postgres_port is None:
        return DatabaseSettings(database_url=None, sqlite_path=path)
    url = f"postgresql://user:CANARY-pw@127.0.0.1:{postgres_port}/none"
    return DatabaseSettings(database_url=url, sqlite_path=path / "unused.db")


def replace_worker_database(app: LabelSuiteCelery, database: DatabaseSettings) -> WorkerDatabase:
    """Point ``app``'s worker sessions at ``database``; return the one they used until now."""
    before = app.worker_database
    app.worker_database = WorkerDatabase(database)
    return before


@asynccontextmanager
async def lite_engine(tmp_path: Path) -> AsyncIterator[tuple[AsyncEngine, DatabaseSettings]]:
    """Yield an engine on a new, migrated SQLite file, whatever ``TEST_DATABASE_URL`` says."""
    database = DatabaseSettings(database_url=None, sqlite_path=tmp_path / "iaa.db")
    engine = create_engine(database)
    try:
        await run_alembic(engine, "upgrade", "head")
        yield engine, database
    finally:
        await engine.dispose()
