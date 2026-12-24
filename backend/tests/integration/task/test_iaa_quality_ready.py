"""What the agreement of the trial rounds has to say about going on and about completing a task
(iaa-computing 5.2).

Spec ``iaa-measures`` 「就緒只看算完沒有」: the signal asks whether the latest round was computed,
never what came out. The results come from answers, through the shipped measures; the actions go
through the real routes.
"""

from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path

import httpx
import pytest
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery
from app.modules.task.models import Task, TaskRun, TaskRunItem, TaskTrialRound
from tests.conftest import make_test_database_settings
from tests.support.browser import Browser
from tests.support.closing import exclusion_of
from tests.support.iaa import RoundState, worker_app
from tests.support.iaa_answers import (
    AnsweredRound,
    Sent,
    add_answered_round,
    computed,
    paths,
)
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import add_team, official, overview_path, send_publication
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import add_official_run

pytestmark = pytest.mark.integration

LEADER = "ready-leader@example.com"
COMPLETE = closure("completed")

type Items = Sequence[Mapping[str, Sent]]
POSITIVE, NEGATIVE = (Sent({"single_label": paths(name)}) for name in ("positive", "negative"))
ALONE: Items = [{"a": POSITIVE}, {"a": NEGATIVE}]
"""Answers of one annotator, who agrees with nobody."""
DIFFERENT: Items = [{"a": POSITIVE, "b": NEGATIVE}, {"a": NEGATIVE, "b": POSITIVE}]


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _value(state: RoundState) -> tuple[str, float | None]:
    """Return the status and the value of the only output type of a computed round."""
    assert (state.status, state.result is not None) == ("done", True)
    assert state.result is not None
    (entry,) = state.result.outputs
    return entry["status"], entry["value"]


async def _leader(client: httpx.AsyncClient, db: AsyncSession, made: AnsweredRound) -> Browser:
    return await sign_in(client, db, LEADER, Role(made.case.task_id, "project_leader"))


async def _official(db: AsyncSession, made: AnsweredRound) -> None:
    """Move the task into its official run, in which nothing is left but the signal."""
    run = await add_official_run(db, made.case.task_id, round_id=made.case.trial_round_id)
    db.add(await exclusion_of(db, run.slots[0]))
    await db.execute(
        update(Task).where(Task.id == made.case.task_id).values(status="official_run_in_progress")
    )
    await db.commit()


async def _is_ready(leader: Browser, made: AnsweredRound) -> bool:
    """Return the signal as the overview tells it."""
    response = await leader.request("GET", overview_path(made.case.task_id))
    assert response.status_code == 200, response.text
    conditions = response.json()["data"]["progress"]["conditions"]
    (signal,) = [each for each in conditions if each["key"] == "qualityReady"]
    assert signal["actual"] is None
    ready: bool = signal["met"]
    return ready


async def _completes(leader: Browser, made: AnsweredRound) -> None:
    response = await send_closure(leader, made.case.task_id, COMPLETE)
    assert response.status_code == 201, response.text
    assert response.json()["data"]["status"] == "completed"


async def test_no_value_does_not_keep_the_official_run_from_starting(
    client: httpx.AsyncClient, account_db: AsyncSession, worker: LabelSuiteCelery
) -> None:
    """[05-02-S96] Scenario: 無法計算不阻擋正式標記."""
    made = await add_answered_round(account_db, ALONE)
    assert _value(await computed(worker, account_db, made)) == ("uncomputable", None)
    await add_team(account_db, made.case.task_id, annotators=3, reviewers=1, arbiters=1)
    leader = await _leader(client, account_db, made)

    response = await send_publication(leader, made.case.task_id, official(1))

    assert response.status_code == 201, response.text
    task = await account_db.get_one(Task, made.case.task_id, populate_existing=True)
    assert task.status == "official_run_in_progress"


async def test_a_round_that_is_being_computed_is_not_ready(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[05-02-S115] Scenario: 就緒訊號在計算中時未就緒."""
    made = await add_answered_round(account_db, DIFFERENT)
    await _official(account_db, made)
    leader = await _leader(client, account_db, made)

    assert await _is_ready(leader, made) is False
    response = await send_closure(leader, made.case.task_id, COMPLETE)

    envelope = assert_status(response, 400, "TASK_CLOSURE_INVALID")
    assert [error["code"] for error in envelope["errors"]] == ["quality_not_ready"]


@pytest.mark.parametrize(
    ("items", "found"),
    [
        pytest.param(ALONE, ("uncomputable", None), id="[05-02-S116] 就緒訊號在無法計算時仍就緒"),
        pytest.param(DIFFERENT, ("computed", -0.5), id="[05-02-S118] 就緒訊號不描述達標"),
    ],
)
async def test_a_computed_round_is_ready_whatever_came_out(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
    items: Items,
    found: tuple[str, float | None],
) -> None:
    made = await add_answered_round(account_db, items)
    assert _value(await computed(worker, account_db, made)) == found
    await _official(account_db, made)
    leader = await _leader(client, account_db, made)

    assert await _is_ready(leader, made) is True
    await _completes(leader, made)


async def test_a_task_without_a_trial_round_is_ready(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[05-02-S117] Scenario: 缺紀錄時就緒訊號不阻擋."""
    made = await add_answered_round(account_db, [{}, {}])
    await _official(account_db, made)
    await _forget_the_trial(account_db, made)
    leader = await _leader(client, account_db, made)

    assert await _is_ready(leader, made) is True


async def _forget_the_trial(db: AsyncSession, made: AnsweredRound) -> None:
    """Delete the round and its run, which the product never does."""
    await db.execute(delete(TaskRunItem).where(TaskRunItem.task_run_id == made.case.run_id))
    await db.execute(delete(TaskRun).where(TaskRun.id == made.case.run_id))
    await db.execute(delete(TaskTrialRound).where(TaskTrialRound.id == made.case.trial_round_id))
    await db.commit()
