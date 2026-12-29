"""When a dry-run round ends and what that does (spec task-lifecycle "試標五個條件都滿足時自動進到
等待 IAA 確認", "任一條件沒滿足就維持試標中", "讀不到的數字不當成零", "整個回合都被排除時照常完成").

The last action goes through the real ``ClosingActionRunner``. The slots, the submissions and
the exclusions are rows; what the reviews have left is set by the test. Real reviews are
in ``test_review_round_end.py``.
"""

import uuid
from collections.abc import Awaitable, Callable, Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.closing import LockedRun
from app.modules.task.errors import TaskLifecycleStateChangedError
from app.modules.task.models import Task, TaskAnnotationAssignment, TaskRun
from app.modules.task.run_progress import ReviewCounts, RunProgress
from app.modules.task.service import RunProgressReader, RunStateError
from tests.conftest import make_test_database_settings
from tests.support.annotation_work import WorkRun
from tests.support.closing import (
    Closer,
    FixedReviews,
    RunningTask,
    RunState,
    add_running_task,
    assert_last_action_replays,
    exclude,
    run_state,
    submit,
)
from tests.support.iaa import RoundCase, round_state, run_task, use_calculator, value, worker_app
from tests.support.mail import PublishSpy
from tests.support.publications import status_records
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

WAITING = "waiting_iaa_confirmation"
RUNNING = "dry_run_in_progress"

Finish = Callable[[AsyncSession, LockedRun], Awaitable[None]]


@pytest.fixture
def celery_app(tmp_path: Path, audit_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> PublishSpy:
    """Record what is sent to the queue."""
    return PublishSpy().install(monkeypatch)


def _finishing(reviews: FixedReviews, **left: int) -> Finish:
    """Return a write that leaves the reviews with ``left``, as the last review would."""

    async def write(_db: AsyncSession, _locked: LockedRun) -> None:
        reviews.set(**left)

    return write


async def _nothing(_db: AsyncSession, _locked: LockedRun) -> None:
    """A closing action that leaves every number as it is."""


def _open(state: RunState) -> tuple[Any, ...]:
    return (state.status, state.ended_at, state.records, state.jobs)


STILL_RUNNING = (RUNNING, None, (), ())


@pytest.mark.parametrize(
    "last", ["assigned work", "submitted work", "reviews", "disputes", "exceptions"]
)
async def test_the_last_open_condition_ends_the_round(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
    last: str,
) -> None:
    """試標五條都滿足才自動轉: each of the five once as the last one.

    The reminder to the project leaders is #740; real reviews are in ``test_review_round_end.py``.
    """
    task = await add_running_task(audit_client, audit_db, held=2, unassigned=1)
    await submit(audit_db, task, 0)
    reviews = FixedReviews()
    leader = await Closer.of(migrated_engine, celery_app, task, reviews=reviews)
    if last != "assigned work":
        await exclude(audit_db, task, 2)
    if last != "submitted work":
        await submit(audit_db, task, 1)
    open_reviews = {"reviews": "pending_review", "disputes": "disputed", "exceptions": "exceptions"}
    if last in open_reviews:
        reviews.set(**{open_reviews[last]: 1})
    await leader.run(_nothing)
    assert _open(await run_state(audit_db, task)) == STILL_RUNNING

    if last == "assigned work":
        await leader.exclude(2)
    elif last == "submitted work":
        # Nobody submits as a closing action: the unit it leaves ends the round when reviewed.
        await submit(audit_db, task, 1)
        await leader.run(_nothing)
    else:
        await leader.run(_finishing(reviews))

    state = await run_state(audit_db, task)
    assert (state.status, state.records) == (WAITING, ("trial_round_completed",))
    assert state.ended_at is not None
    assert state.ended_at == state.updated_at
    assert (state.iaa_status, state.jobs) == ("pending", (leader.membership_id,))
    assert len(sent.calls) == 1


async def test_the_computation_is_only_sent_once_the_round_has_ended_for_everyone(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The order: the message leaves after the commit, never before."""
    task = await add_running_task(audit_client, audit_db, unassigned=1)
    leader = await Closer.of(migrated_engine, celery_app, task)
    seen: list[bool] = []
    schedule = "app.modules.task.service.iaa_schedule.IaaScheduleService.dispatch"

    async def dispatch(_self: object, _ticket: object) -> None:
        seen.append((await run_state(audit_db, task)).status == WAITING)

    monkeypatch.setattr(schedule, dispatch)
    await leader.exclude(0)

    assert seen == [True]


async def test_a_new_round_does_not_end_by_what_the_last_one_did(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
) -> None:
    """[03-03-S200] 新回合不會立刻轉回等待確認."""
    first = await add_running_task(audit_client, audit_db, held=1)
    await submit(audit_db, first, 0)
    leader = await Closer.of(migrated_engine, celery_app, first)
    await leader.run(_nothing)
    row = await add_trial_round(audit_db, first.id, holders=first.ready.annotators)
    await audit_db.execute(update(Task).where(Task.id == first.id).values(status=RUNNING))
    await audit_db.commit()
    work = WorkRun(first.id, row.cycle_id, row.run_id)
    second = RunningTask(first.ready, "dry_run", row.round_id, work, row.slots)

    await leader.run(_nothing, run_id=row.run_id)

    state = await run_state(audit_db, second)
    assert (state.status, state.ended_at, len(state.jobs)) == (RUNNING, None, 1)
    assert len(sent.calls) == 1


async def test_excluded_work_does_not_hold_the_round_open(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
) -> None:
    """[03-03-S201] 被排除的作業不算進完成度."""
    task = await add_running_task(audit_client, audit_db, held=5, unassigned=1)
    for slot in range(5):
        await submit(audit_db, task, slot)
    leader = await Closer.of(migrated_engine, celery_app, task)

    await leader.exclude(5)

    progress = await RunProgressReader(audit_db, reviews=FixedReviews()).read(
        task.id, task.work.run_id
    )
    assert progress == RunProgress(0, 0, 5, 0, 0, 0)
    assert (await run_state(audit_db, task)).status == WAITING


async def test_work_nobody_holds_keeps_the_round_open(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
) -> None:
    """未指派的試標作業擋住自動轉換. That every review is done is set here."""
    task = await add_running_task(audit_client, audit_db, held=3)
    for slot in (0, 1):
        await submit(audit_db, task, slot)
    await audit_db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == task.slots[2])
        .values(assignee_membership_id=None)
    )
    await audit_db.commit()
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer")

    await reviewer.run(_nothing)

    assert _open(await run_state(audit_db, task)) == STILL_RUNNING
    progress = await RunProgressReader(audit_db).read(task.id, task.work.run_id)
    assert progress is not None
    assert (progress.unassigned, progress.unsubmitted) == (1, 0)
    assert sent.calls == []


@pytest.mark.parametrize(
    ("left", "numbers"),
    [
        pytest.param({"pending_review": 1}, (1, 0, 0), id="還有待審就維持試標中"),
        pytest.param({"disputed": 1}, (0, 1, 0), id="待審核與待仲裁分開列"),
    ],
)
async def test_an_open_review_and_an_open_dispute_are_counted_apart(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    left: dict[str, int],
    numbers: tuple[int, int, int],
) -> None:
    task = await add_running_task(audit_client, audit_db, held=1)
    await submit(audit_db, task, 0)
    reviews = FixedReviews()
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer", reviews=reviews)

    await reviewer.run(_finishing(reviews, **left))

    assert _open(await run_state(audit_db, task)) == STILL_RUNNING
    progress = await RunProgressReader(audit_db, reviews=reviews).read(task.id, task.work.run_id)
    assert progress == RunProgress(0, 0, 1, *numbers)


@pytest.mark.parametrize(
    "output",
    [
        pytest.param("single_label", id="從試標完成到算完"),
        pytest.param("probe_output", id="平台名單以外的輸出類型也能完成"),
    ],
)
async def test_the_round_is_computed_after_it_ended(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
    monkeypatch: pytest.MonkeyPatch,
    output: str,
) -> None:
    """The whole way; an output type the platform does not list takes it as well."""
    use_calculator(monkeypatch, value(0.8231), keys=(output,))
    task = await add_running_task(audit_client, audit_db, unassigned=1, outputs=(output,))
    leader = await Closer.of(migrated_engine, celery_app, task)

    await leader.exclude(0)
    case = RoundCase(task.id, task.round_id, task.work.run_id, leader.membership_id)
    job = (await round_state(audit_db, case)).job
    run_task(celery_app, job.id)

    computed = await round_state(audit_db, case)
    assert (computed.status, computed.job.status) == ("done", "done")
    assert computed.result is not None
    assert [entry["output_key"] for entry in computed.result.outputs] == [output]
    assert (await run_state(audit_db, task)).status == WAITING


async def test_the_system_ends_the_round_and_the_job_names_who_did_the_last_action(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
) -> None:
    """Scenario: 系統的轉換以系統身分記錄."""
    task = await add_running_task(audit_client, audit_db, unassigned=1)
    reviewer = await Closer.of(migrated_engine, celery_app, task, "reviewer")

    await reviewer.exclude(0)

    (record,) = await status_records(audit_db, task.id)
    assert (record.actor_user_id, record.actor_role) == (None, "system")
    assert record.payload_summary == {
        "changes": {"status": {"from": RUNNING, "to": WAITING}},
        "details": {"reason_code": "trial_round_completed"},
    }
    assert (await run_state(audit_db, task)).jobs == (reviewer.membership_id,)


async def test_excluding_everything_ends_the_round(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
) -> None:
    """Scenario: 排除最後一筆作業, with the review source that stands today."""
    task = await add_running_task(audit_client, audit_db, unassigned=6)
    for slot in range(5):
        await exclude(audit_db, task, slot)
    leader = await Closer.of(migrated_engine, celery_app, task)

    await leader.exclude(5)

    state = await run_state(audit_db, task)
    assert (state.status, state.exclusions, len(state.jobs)) == (WAITING, 6, 1)
    assert state.ended_at is not None


class UnreadableReviews(FixedReviews):
    """A review source that fails."""

    async def counts(self, *_: Any) -> ReviewCounts:
        raise ConnectionError("CANARY-lost the connection")


async def test_reviews_that_cannot_be_read_undo_the_closing_action(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 審核的數字讀不到."""
    task = await add_running_task(audit_client, audit_db, unassigned=1)
    before = await run_state(audit_db, task)
    leader = await Closer.of(migrated_engine, celery_app, task, reviews=UnreadableReviews())

    with pytest.raises(ConnectionError):
        await leader.exclude(0)

    assert await run_state(audit_db, task) == before


async def test_a_run_without_work_is_not_a_finished_one(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """No slot at all is unknown, not zero left."""
    task = await add_running_task(audit_client, audit_db)
    before = await run_state(audit_db, task)
    leader = await Closer.of(migrated_engine, celery_app, task)

    with pytest.raises(RunStateError):
        await leader.run(_nothing)

    assert await run_state(audit_db, task) == before


async def _complete(db: AsyncSession, task: RunningTask) -> None:
    """Mark the task completed, as its project leader will."""
    await db.execute(update(Task).where(Task.id == task.id).values(status="completed"))
    await db.commit()


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_repeating_the_action_that_ended_the_run_gets_its_result(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
    kind: Any,
) -> None:
    """Scenario: 重送讓回合完成的那個動作, in the trial and in the official run."""
    task = await add_running_task(audit_client, audit_db, kind=kind, unassigned=1)
    leader = await Closer.of(migrated_engine, celery_app, task)

    await assert_last_action_replays(
        audit_db,
        task,
        lambda: leader.exclude(0, replays=True),
        ended=None if kind == "dry_run" else lambda: _complete(audit_db, task),
    )

    assert (await run_state(audit_db, task)).exclusions == 1
    assert len(sent.calls) == (1 if kind == "dry_run" else 0)


async def test_an_action_after_the_run_ended_is_refused(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
) -> None:
    """Scenario: 回合結束後才到的新動作: waiting, in the official run, and completed."""
    trial = await add_running_task(audit_client, audit_db, unassigned=2)
    official = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)
    first = await Closer.of(migrated_engine, celery_app, trial)
    second = await Closer.of(migrated_engine, celery_app, official)
    await audit_db.execute(update(Task).where(Task.id == trial.id).values(status=WAITING))
    await audit_db.commit()
    ended_trial_run = (await _trial_run(audit_db, official)) or uuid.uuid4()
    before = [await run_state(audit_db, task) for task in (trial, official)]

    for late in (
        first.exclude(0, replays=True),
        second.exclude(0, run_id=ended_trial_run),
        second.exclude(0, run_id=uuid.uuid4()),
    ):
        with pytest.raises(TaskLifecycleStateChangedError):
            await late

    assert [await run_state(audit_db, task) for task in (trial, official)] == before
    await _complete(audit_db, official)
    with pytest.raises(TaskLifecycleStateChangedError):
        await second.exclude(0)
    assert (await run_state(audit_db, official)).exclusions == 0


async def _trial_run(db: AsyncSession, task: RunningTask) -> uuid.UUID | None:
    """Return the dry run of the task's ended round."""
    found = await db.scalar(select(TaskRun.id).where(TaskRun.trial_round_id == task.round_id))
    await db.rollback()
    return found


async def test_a_closing_action_in_the_official_run_never_ends_it(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
    sent: PublishSpy,
) -> None:
    """Completing the task is the project leader's; the last action only leaves nothing open."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)
    leader = await Closer.of(migrated_engine, celery_app, task)

    await leader.exclude(0)

    state = await run_state(audit_db, task)
    assert (state.status, state.exclusions, state.jobs) == ("official_run_in_progress", 1, ())
    assert sent.calls == []


async def test_a_queue_that_is_down_does_not_undo_the_closing_action(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 計算送不進佇列時收尾動作仍成立 (really fails against a closed port)."""
    task = await add_running_task(audit_client, audit_db, unassigned=1)
    leader = await Closer.of(migrated_engine, celery_app, task)

    await leader.exclude(0)

    state = await run_state(audit_db, task)
    assert (state.status, state.iaa_status, state.exclusions) == (WAITING, "failed", 1)
    case = RoundCase(task.id, task.round_id, task.work.run_id, leader.membership_id)
    assert (await round_state(audit_db, case)).job.status == "failed"
