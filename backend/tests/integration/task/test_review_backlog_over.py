"""The job that hands waiting reviews out, for a run that is over by then (review-assignment 7.5).

A message can come late, and nothing of a round that has ended is assigned any more.
"""

import asyncio
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.models import Task
from app.modules.task.service.review_backlog import ASSIGN_WAITING_REVIEWS_TASK
from tests.conftest import make_test_database_settings
from tests.support.annotation_work import WorkRun, add_record
from tests.support.iaa import worker_app
from tests.support.publications import end_round
from tests.support.review_floor import add_floor
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


async def test_a_job_for_a_run_that_is_over_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """A message can come late; the job asks again what is running."""
    floor = await add_floor(client, account_db, kind="dry_run", pending=[None], slots=0)
    await account_db.execute(update(Task).values(status="waiting_iaa_confirmation"))
    await account_db.commit()

    args = (str(floor.ready.id), str(floor.work.run_id))
    await asyncio.to_thread(worker.tasks[ASSIGN_WAITING_REVIEWS_TASK].apply, args=args)

    assert await floor.pending() == {None: 1}


async def test_a_job_for_a_round_that_is_over_leaves_it_when_the_next_one_runs(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """Scenario: 背景工作來晚了，那一回合已經結束."""
    floor = await add_floor(client, account_db, kind="dry_run", pending=[None], slots=0)
    await end_round(account_db, floor.ready.id)
    holder = floor.annotators[0].member
    following = await add_trial_round(account_db, floor.ready.id, holders=[holder])
    await account_db.execute(update(Task).values(status="dry_run_in_progress"))
    work = WorkRun(floor.ready.id, following.cycle_id, following.run_id)
    await add_record(account_db, work, following.slots[0], holder, "submitted")
    job = worker.tasks[ASSIGN_WAITING_REVIEWS_TASK]

    for run_id, given in ((floor.work.run_id, None), (following.run_id, 0)):
        args = (str(floor.ready.id), str(run_id))
        assert (await asyncio.to_thread(job.apply, args=args)).successful()

        assert await floor.given(following.slots[0]) == [given]
        assert await floor.given(floor.prepared[0]) == [None], "its round is over"
