"""What the review units leave open of a run (spec review-unit-state "完成檢查數真的審核單位").

``REVIEW_PROGRESS`` over real units.
"""

from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationAssignment, TaskTrialRound
from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service import REVIEW_PROGRESS
from tests.conftest import make_test_database_settings
from tests.support.closing import (
    Closer,
    RunningTask,
    add_running_task,
    assert_review_counts_hold,
    run_state,
    submit,
)
from tests.support.iaa import worker_app
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import overview_path
from tests.support.review_sending import floor_of, really_review
from tests.support.review_units import give_unit
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_result

pytestmark = pytest.mark.integration


@pytest.fixture
def celery_app(tmp_path: Path, audit_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def _left(task: RunningTask) -> dict[str, int | None]:
    """Return what the project leader reads of each condition."""
    response = await task.ready.leader.request("GET", overview_path(task.id))
    conditions = response.json()["data"]["progress"]["conditions"]
    return {each["key"]: each["actual"] for each in conditions}


async def test_the_counts_are_those_of_the_units(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 逐一個數起來等於合計, and every source has to hold to the same."""
    db, slot = account_db, TaskAnnotationAssignment
    task = await add_running_task(client, db, kind="official_run", held=6, unassigned=1)
    reviewer = task.ready.reviewers[0]
    for number in range(5):
        await submit(db, task, number)
    await give_unit(db, task.slots[0], reviewer)
    await really_review(await floor_of(db, task), task.slots[2], reviewer)
    for number in (3, 4):
        await really_review(await floor_of(db, task), task.slots[number], reviewer, settled=True)

    left = await assert_review_counts_hold(
        REVIEW_PROGRESS, db, task.id, task.work.run_id, open_dispute=True
    )

    assert left == ReviewCounts(pending_review=2, disputed=1, exceptions=0)
    state = REVIEW_PROGRESS.unit_state(slot.id.expression)
    of_run = select(slot.id).where(slot.task_run_id == task.work.run_id)
    assert list(await db.scalars(of_run.where(state == "disputed"))) == [task.slots[2]]
    assert len(list(await db.scalars(of_run.where(state == "pending")))) == 2


async def test_a_unit_nobody_has_keeps_the_round_open(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 沒有人接手的單位擋住回合結束."""
    task = await add_running_task(audit_client, audit_db, held=1, unassigned=1)
    await submit(audit_db, task, 0)
    leader = await Closer.of(migrated_engine, celery_app, task, reviews=REVIEW_PROGRESS)

    await leader.exclude(1)

    state = await run_state(audit_db, task)
    assert (state.status, state.exclusions, state.ended_at) == ("dry_run_in_progress", 1, None)
    assert (await _left(task))["reviewsFinalized"] == 1


async def test_a_submission_without_a_unit_is_a_fault_and_not_done(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    """Scenario: 有送出卻沒有單位時不當成沒有; a dry run's closing action has no endpoint yet, so
    the 500 is seen on completing the official run."""
    trial = await add_running_task(audit_client, audit_db, held=1, unassigned=1)
    official = await add_running_task(audit_client, audit_db, kind="official_run", held=1)
    await add_result(audit_db, official.round_id, 0.8)
    for task in (trial, official):
        await submit(audit_db, task, 0)
    await audit_db.execute(delete(AnnotationReviewUnit))
    await audit_db.commit()
    before = [await run_state(audit_db, task) for task in (trial, official)]
    leader = await Closer.of(migrated_engine, celery_app, trial, reviews=REVIEW_PROGRESS)

    with pytest.raises(LookupError):
        await leader.exclude(1)
    refused = await send_closure(official.ready.leader, official.id, closure("completed"))

    assert_status(refused, 500, "INTERNAL_ERROR")
    assert [await run_state(audit_db, task) for task in (trial, official)] == before
    ended = await audit_db.scalar(
        select(TaskTrialRound.completed_at).where(TaskTrialRound.id == trial.round_id)
    )
    assert ended is None


async def test_finished_reviews_end_the_round(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    celery_app: LabelSuiteCelery,
) -> None:
    task = await add_running_task(audit_client, audit_db, held=1, unassigned=1)
    await submit(audit_db, task, 0)
    floor = await floor_of(audit_db, task)
    await really_review(floor, task.slots[0], task.ready.reviewers[0], settled=True)
    leader = await Closer.of(migrated_engine, celery_app, task, reviews=REVIEW_PROGRESS)

    await leader.exclude(1)

    assert (await run_state(audit_db, task)).status == "waiting_iaa_confirmation"
