"""What the overview says is left of the run in progress (spec task-overview "概覽給出目前這一次執行
的條件與剩餘數", "還沒有人送出時審核與爭議不算完成"; api-contract §getTaskOverview).

Real login and the real route. The slots, the submissions and the exclusions are rows; where a
test needs more than "every submission awaits its review", it replaces ``REVIEW_PROGRESS`` the
way #1229 will.
"""

from collections.abc import Callable
from dataclasses import replace
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import Task
from app.modules.task.service import run_progress_reader
from tests.support.annotation_work import WorkRun
from tests.support.browser import Browser
from tests.support.closing import (
    FixedReviews,
    RunningTask,
    add_running_task,
    exclude,
    run_state,
    submit,
)
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.lifecycle import closure, send_closure
from tests.support.publications import add_ready_task, end_round, overview_path, published
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import add_official_run

pytestmark = pytest.mark.integration

COMPLETE = closure("completed")
NO_REVIEW_DATA = [("reviewsFinalized", False, None), ("disputesResolved", False, None)]
CODES = {
    "submittedWork": "work_not_submitted",
    "reviewsFinalized": "reviews_not_final",
    "disputesResolved": "disputes_open",
    "exceptionsResolved": "exceptions_open",
    "qualityReady": "quality_not_ready",
}
"""What completing the task answers for each condition that is not met."""

Listed = list[tuple[str, bool, int | None]]


@pytest.fixture
def reviews(monkeypatch: pytest.MonkeyPatch) -> FixedReviews:
    """Answer for the reviews with the counts a test sets; at first nothing is left."""
    fixed = FixedReviews()
    # nosemgrep: label-suite-test-self-mock-object -- T4 the review seam, design D2
    monkeypatch.setattr(run_progress_reader, "REVIEW_PROGRESS", fixed)
    return fixed


async def _progress(browser: Browser, task: RunningTask) -> Any:
    response = await browser.request("GET", overview_path(task.id))
    assert response.status_code == 200, response.text
    return response.json()["data"]["progress"]


async def _left(task: RunningTask) -> tuple[bool, Listed]:
    """Return ``canComplete`` and each condition as the project leader reads them."""
    progress = await _progress(task.ready.leader, task)
    assert set(progress) == {"canComplete", "conditions"}
    assert all(set(item) == {"key", "met", "actual"} for item in progress["conditions"])
    return progress["canComplete"], [
        (item["key"], item["met"], item["actual"]) for item in progress["conditions"]
    ]


async def test_what_is_left_of_a_round(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 試標中的剩餘數. A reviewer of the task is not told."""
    task = await add_running_task(audit_client, audit_db, held=12, unassigned=1)
    for slot in range(12):
        await submit(audit_db, task, slot)
    reviewer = await sign_in(audit_client, audit_db, "r@example.com", Role(task.id, "reviewer"))

    assert await _left(task) == (
        False,
        [
            ("assignedWork", False, 1),
            ("submittedWork", True, 0),
            ("reviewsFinalized", False, 12),
            ("disputesResolved", True, 0),
            ("exceptionsResolved", True, 0),
        ],
    )
    assert await _progress(reviewer, task) is None


async def test_what_is_left_of_the_official_run(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 正式標記中的剩餘數: nobody holding it is not submitted either."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", held=3, unassigned=2)

    assert await _left(task) == (
        False,
        [
            ("submittedWork", False, 5),
            *NO_REVIEW_DATA,
            ("exceptionsResolved", True, 0),
            ("qualityReady", True, None),
        ],
    )


@pytest.mark.parametrize(
    ("submitted", "unassigned", "left", "iaa_status", "missing"),
    [
        pytest.param(1, 0, {}, "done", ["submittedWork"], id="not submitted"),
        pytest.param(2, 1, {}, "done", ["submittedWork"], id="nobody holds it"),
        pytest.param(2, 0, {"pending_review": 1}, "done", ["reviewsFinalized"], id="reviews"),
        pytest.param(2, 0, {"disputed": 1}, "done", ["disputesResolved"], id="disputes"),
        pytest.param(2, 0, {"exceptions": 1}, "done", ["exceptionsResolved"], id="exceptions"),
        pytest.param(2, 0, {}, "pending", ["qualityReady"], id="computing"),
        pytest.param(2, 0, {}, "failed", ["qualityReady"], id="computation failed"),
        pytest.param(
            1,
            0,
            {"pending_review": 1, "disputed": 1, "exceptions": 1},
            "failed",
            list(CODES),
            id="everything",
        ),
        pytest.param(2, 0, {}, "done", [], id="nothing"),
    ],
)
async def test_the_conditions_and_completing_the_task_agree(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    reviews: FixedReviews,
    submitted: int,
    unassigned: int,
    left: dict[str, int],
    iaa_status: str,
    missing: list[str],
) -> None:
    """Scenario: 條件和標記完成的結果一致."""
    task = await add_running_task(
        audit_client,
        audit_db,
        kind="official_run",
        held=2,
        unassigned=unassigned,
        iaa_status=iaa_status,
    )
    for slot in range(submitted):
        await submit(audit_db, task, slot)
    reviews.set(**left)

    can_complete, listed = await _left(task)
    response = await send_closure(task.ready.leader, task.id, COMPLETE)

    assert [key for key, met, _ in listed if not met] == missing
    assert can_complete is (response.status_code == 201) is (missing == [])
    errors = response.json().get("errors") or []
    assert [error["code"] for error in errors] == [CODES[key] for key in missing]


async def test_only_before_the_first_submission_the_two_differ(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 條件和標記完成的結果一致, the exception: completing does not name the reviews."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", held=1)

    can_complete, listed = await _left(task)
    response = await send_closure(task.ready.leader, task.id, COMPLETE)

    assert can_complete is False
    assert [key for key, met, _ in listed if not met] == [
        "submittedWork",
        "reviewsFinalized",
        "disputesResolved",
    ]
    assert response.status_code == 400
    assert [error["code"] for error in response.json()["errors"]] == ["work_not_submitted"]


async def test_reading_never_moves_the_task_on(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reviews: FixedReviews
) -> None:
    """Scenario: 讀取概覽不會推進任務."""
    task = await add_running_task(audit_client, audit_db, held=1)
    await submit(audit_db, task, 0)
    before = await run_state(audit_db, task)

    first, second = await _left(task), await _left(task)

    assert first == second
    assert first[0] is True
    assert all(met and actual == 0 for _, met, actual in first[1])
    assert await run_state(audit_db, task) == before
    assert before.status == "dry_run_in_progress"


async def test_a_round_nobody_submitted_to_has_no_review_data_yet(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
) -> None:
    """Scenario: 剛發布還沒有人送出, the dry run, published for real."""
    serve_source(ScriptedDatasetSource(item_ids(100)))
    ready = await add_ready_task(audit_client, audit_db)
    await published(ready)

    response = await ready.leader.request("GET", overview_path(ready.id))

    progress = response.json()["data"]["progress"]
    assert progress["canComplete"] is False
    assert [(c["key"], c["met"], c["actual"]) for c in progress["conditions"]] == [
        ("assignedWork", True, 0),
        ("submittedWork", False, 60),
        *NO_REVIEW_DATA,
        ("exceptionsResolved", True, 0),
    ]


async def test_what_was_submitted_in_the_trial_is_no_review_data_of_the_official_run(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 剛發布還沒有人送出, the official run after a trial with a submission."""
    trial = await add_running_task(audit_client, audit_db, held=1)
    await submit(audit_db, trial, 0)
    await end_round(audit_db, trial.id)
    row = await add_official_run(
        audit_db, trial.id, holders=[trial.ready.annotators[0]], round_id=trial.round_id
    )
    await audit_db.execute(
        update(Task).where(Task.id == trial.id).values(status="official_run_in_progress")
    )
    await audit_db.commit()
    work = WorkRun(trial.id, row.cycle_id, row.run_id)
    official = replace(trial, kind="official_run", work=work, slots=row.slots)

    can_complete, listed = await _left(official)

    assert can_complete is False
    assert listed[:3] == [("submittedWork", False, 1), *NO_REVIEW_DATA]


async def test_the_first_submission_brings_the_review_numbers(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 第一筆送出之後."""
    task = await add_running_task(audit_client, audit_db, held=2)
    await submit(audit_db, task, 0)

    _, listed = await _left(task)

    assert listed[1:4] == [
        ("submittedWork", False, 1),
        ("reviewsFinalized", False, 1),
        ("disputesResolved", True, 0),
    ]


async def test_a_run_that_was_excluded_as_a_whole_has_nothing_left(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 全部被排除時兩項仍算完成."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=2)
    await exclude(audit_db, task, 0)
    await exclude(audit_db, task, 1)

    can_complete, listed = await _left(task)
    response = await send_closure(task.ready.leader, task.id, COMPLETE)

    assert can_complete is True
    assert listed[1:3] == [("reviewsFinalized", True, 0), ("disputesResolved", True, 0)]
    assert response.status_code == 201, response.text


async def test_numbers_that_cannot_be_read_are_unknown_and_not_zero(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """A published run always has work; without any slot nothing can be said about it."""
    task = await add_running_task(audit_client, audit_db)

    can_complete, listed = await _left(task)

    assert can_complete is False
    assert len(listed) == 5
    assert all((met, actual) == (False, None) for _, met, actual in listed)
