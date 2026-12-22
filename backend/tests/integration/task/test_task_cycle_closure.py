"""Going back to draft and completing a task (spec task-lifecycle "退回草稿關閉目前這一輪並保留
所有資料", "退回草稿只看任務狀態", "退回原因選填且至多 500 字", "結案五個條件都滿足才能標記完成",
"結案被擋時一次列出全部原因").

Real login and the real route. The work of a run is rows; what the reviews have left is set by
replacing ``REVIEW_PROGRESS``, the way #1229 will, because no review can be recorded yet.
"""

import json
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import Task, TaskMembership
from app.modules.task.run_progress import ReviewCounts
from app.modules.task.service import run_progress_reader
from tests.conftest import make_test_database_settings
from tests.support.annotation_work import WorkRun
from tests.support.closing import (
    FixedReviews,
    RunningTask,
    add_running_task,
    exclude,
    submit,
)
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.iaa import (
    RoundCase,
    add_job,
    round_state,
    run_task,
    use_calculator,
    value,
    worker_app,
)
from tests.support.lifecycle import closure, cycle_state, kept_rows, send_closure
from tests.support.publications import end_round, overview_path, published
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_official_run, add_result, add_trial_round

pytestmark = pytest.mark.integration

COMPLETE = closure("completed")
REASON = "標記說明要重寫"


@pytest.fixture
def reviews(monkeypatch: pytest.MonkeyPatch) -> FixedReviews:
    """Answer for the reviews with the counts a test sets; at first nothing is left."""
    fixed = FixedReviews()
    # nosemgrep: label-suite-test-self-mock-object -- T4 the review seam, design D2
    monkeypatch.setattr(run_progress_reader, "REVIEW_PROGRESS", fixed)
    return fixed


async def _waiting(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    iaa_status: str = "done",
    held: int = 0,
    unassigned: int = 0,
) -> RunningTask:
    """Return a task whose R1 has ended."""
    task = await add_running_task(client, db, held=held, unassigned=unassigned)
    await end_round(db, task.id, iaa_status=iaa_status)
    return task


async def _closed(task: RunningTask, body: object) -> dict[str, Any]:
    response = await send_closure(task.ready.leader, task.id, body)
    assert response.status_code == 201, response.text
    assert response.headers["Location"] == overview_path(task.id)
    assert response.headers["Cache-Control"] == "private, no-store"
    data: dict[str, Any] = response.json()["data"]
    return data


async def _refused(db: AsyncSession, task: RunningTask, body: object) -> list[tuple[str, str]]:
    """Send a closure that must change nothing; return its fields and codes."""
    before = (await cycle_state(db, task.id), await kept_rows(db))
    response = await send_closure(task.ready.leader, task.id, body)
    envelope = assert_status(response, 400, "TASK_CLOSURE_INVALID")
    assert (await cycle_state(db, task.id), await kept_rows(db)) == before
    said = json.dumps([envelope["message"], [error["message"] for error in envelope["errors"]]])
    assert not any(character.isdigit() for character in said)
    assert {error["location"] for error in envelope["errors"]} == {"body"}
    return [(error["field"], error["code"]) for error in envelope["errors"]]


async def test_going_back_to_draft_deletes_and_rewrites_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S236] 退回草稿不刪任何既有紀錄."""
    task = await _waiting(audit_client, audit_db, held=2, unassigned=1)
    await submit(audit_db, task, 0)
    await submit(audit_db, task, 1)
    await exclude(audit_db, task, 2)
    case = RoundCase(task.id, task.round_id, task.work.run_id, task.ready.reviewers[0])
    await add_job(audit_db, case, status="done")
    await add_result(audit_db, task.round_id, 0.8231)
    before = await kept_rows(audit_db)
    assert [name for name, rows in before.items() if not rows] == ["annotation_history_event"]

    data = await _closed(task, closure(reason=REASON))

    closed_at = data.pop("closedAt")
    assert data == {"kind": "returned_to_draft", "cycleNo": 1, "status": "draft"}
    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("draft", None)
    assert state.cycles == (("rejected", REASON),)
    assert state.reasons == ("returned_to_draft",)
    assert closed_at.startswith(state.updated_at.strftime("%Y-%m-%dT%H:%M:%S"))
    assert await kept_rows(audit_db) == before


async def test_the_rounds_start_again_from_one_after_going_back(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    serve_source: Callable[[DatasetItemSource], None],
) -> None:
    """[03-03-S327] 退回草稿後重新從 R1 算."""
    serve_source(ScriptedDatasetSource(item_ids(100)))
    task = await _waiting(audit_client, audit_db, unassigned=1)
    await exclude(audit_db, task, 0)
    await add_trial_round(audit_db, task.id, ended=True, iaa_status="done")
    before = await kept_rows(audit_db)

    await _closed(task, closure(latest=2))
    data = await published(task.ready)

    assert (data["cycleNo"], data["roundNo"]) == (2, 1)
    after = await kept_rows(audit_db)
    for name, rows in before.items():
        assert set(map(repr, rows)) <= set(map(repr, after[name])), name
    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("dry_run_in_progress", 2)
    assert state.cycles == (("rejected", ""), (None, ""))


@pytest.mark.parametrize("reason", ["", "   ", "\n\t "])
async def test_a_reason_is_optional(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reason: str
) -> None:
    """Scenario: 退回的理由是選填."""
    task = await _waiting(audit_client, audit_db)

    await _closed(task, closure(reason=reason))

    assert (await cycle_state(audit_db, task.id)).cycles == (("rejected", ""),)


async def test_a_reason_over_the_limit_keeps_the_task_where_it_is(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 退回原因超過 500 字時退不回去; an emoji is one character."""
    task = await _waiting(audit_client, audit_db)
    longest = "測" * 499 + "🙂"

    refused = await _refused(audit_db, task, closure(reason=longest + "多"))
    assert refused == [("reason", "too_long")]
    await _closed(task, closure(reason=f"  {longest}\n"))

    assert (await cycle_state(audit_db, task.id)).cycles == (("rejected", longest),)


async def test_the_other_reasons_that_are_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reviews: FixedReviews
) -> None:
    """Scenario: 原因的其他錯誤. A reason and the open conditions are named together."""
    waiting = await _waiting(audit_client, audit_db)
    official = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)

    nul = await _refused(audit_db, waiting, closure(reason="CANARY\x00reason"))
    given = await _refused(audit_db, official, closure("completed", reason=REASON))
    blank = await _refused(audit_db, official, closure("completed", reason=" "))
    body = closure()
    del body["reason"]
    missing = await send_closure(waiting.ready.leader, waiting.id, body)

    assert nul == [("reason", "invalid_characters")]
    assert given == blank == [("reason", "reason_not_allowed"), ("", "work_not_submitted")]
    assert_status(missing, 422, "VALIDATION_FAILED")


@pytest.mark.parametrize("iaa_status", ["pending", "failed"])
async def test_going_back_only_asks_for_the_status(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, iaa_status: str
) -> None:
    """Scenario: 計算沒有結束也能退回: no annotator left, and no dataset for a pool."""
    task = await _waiting(audit_client, audit_db, iaa_status=iaa_status)
    await audit_db.execute(
        update(TaskMembership)
        .where(TaskMembership.id.in_(task.ready.annotators))
        .values(membership_status="disabled")
    )
    await audit_db.commit()

    assert (await _closed(task, closure()))["status"] == "draft"


async def test_a_computation_under_way_ends_in_the_closed_cycle(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 正在算的計算照常算完."""
    use_calculator(monkeypatch, value(0.8231))
    task = await _waiting(audit_client, audit_db, iaa_status="pending", held=1)
    case = RoundCase(task.id, task.round_id, task.work.run_id, task.ready.reviewers[0])
    job_id = await add_job(audit_db, case)

    await _closed(task, closure())
    with worker_app(make_test_database_settings(tmp_path)) as app:
        run_task(app, job_id)

    computed = await round_state(audit_db, case)
    assert (computed.status, computed.job.status) == ("done", "done")
    assert computed.result is not None
    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("draft", None)


async def test_a_task_is_completed_once_nothing_is_left(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reviews: FixedReviews
) -> None:
    """[03-03-S202] 結案五條都滿足才完成. Real reviews are #1229 and #781."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", held=2)
    await submit(audit_db, task, 0)
    before = await cycle_state(audit_db, task.id)
    assert await _refused(audit_db, task, COMPLETE) == [("", "work_not_submitted")]
    await submit(audit_db, task, 1)
    kept = await kept_rows(audit_db)

    data = await _closed(task, COMPLETE)

    del data["closedAt"]
    assert data == {"kind": "completed", "cycleNo": 1, "status": "completed"}
    assert before.cycles == ((None, ""),)
    state = await cycle_state(audit_db, task.id)
    assert (state.status, state.current) == ("completed", 1)
    assert state.cycles == (("completed", ""),)
    assert state.reasons == ("official_run_completed",)
    assert await kept_rows(audit_db) == kept
    overview = await task.ready.leader.request("GET", overview_path(task.id))
    assert overview.json()["data"]["currentCycleNo"] == 1


async def test_an_agreement_without_a_value_is_ready(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reviews: FixedReviews
) -> None:
    """[03-03-S204] 算不出來也算就緒."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", held=1)
    await add_result(audit_db, task.round_id, None)
    await submit(audit_db, task, 0)

    assert (await _closed(task, COMPLETE))["status"] == "completed"


class TrialReviewsOpen:
    """Reviews that are only open in the trial run; the official run has none left."""

    def __init__(self, official_run_id: uuid.UUID) -> None:
        self._official = official_run_id

    async def counts(
        self, _db: AsyncSession, _task_id: uuid.UUID, run_id: uuid.UUID, _submitted: int
    ) -> ReviewCounts:
        left = 0 if run_id == self._official else 3
        return ReviewCounts(pending_review=left, disputed=left, exceptions=left)


async def test_the_trial_run_does_not_count_towards_completing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 試標的例外不算進結案."""
    trial = await _waiting(audit_client, audit_db, held=1, unassigned=1)
    await exclude(audit_db, trial, 1)
    row = await add_official_run(
        audit_db, trial.id, holders=[trial.ready.annotators[0]], round_id=trial.round_id
    )
    official = RunningTask(
        trial.ready,
        "official_run",
        trial.round_id,
        WorkRun(trial.id, row.cycle_id, row.run_id),
        row.slots,
    )
    await audit_db.execute(
        update(Task).where(Task.id == trial.id).values(status="official_run_in_progress")
    )
    await audit_db.commit()
    await submit(audit_db, official, 0)
    # nosemgrep: label-suite-test-self-mock-object -- T4 the review seam, design D2
    monkeypatch.setattr(run_progress_reader, "REVIEW_PROGRESS", TrialReviewsOpen(row.run_id))

    assert (await _closed(official, COMPLETE))["status"] == "completed"


@pytest.mark.parametrize("iaa_status", ["pending", "failed"])
async def test_the_quality_must_be_computed(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    reviews: FixedReviews,
    iaa_status: str,
) -> None:
    """Scenario: 品質指標還在算就擋下結案."""
    task = await add_running_task(
        audit_client, audit_db, kind="official_run", held=1, iaa_status=iaa_status
    )
    await submit(audit_db, task, 0)

    assert await _refused(audit_db, task, COMPLETE) == [("", "quality_not_ready")]


async def test_every_open_condition_is_named_at_once(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reviews: FixedReviews
) -> None:
    """[03-03-S205] 結案被擋要逐項列原因. Real disputes are #781."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", held=2)
    await submit(audit_db, task, 0)
    await submit(audit_db, task, 1)
    reviews.set(disputed=2, exceptions=1)

    assert await _refused(audit_db, task, COMPLETE) == [
        ("", "disputes_open"),
        ("", "exceptions_open"),
    ]

    reviews.set(pending_review=4, disputed=2, exceptions=1)
    assert await _refused(audit_db, task, COMPLETE) == [
        ("", "reviews_not_final"),
        ("", "disputes_open"),
        ("", "exceptions_open"),
    ]


async def test_work_nobody_holds_is_not_submitted_either(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reviews: FixedReviews
) -> None:
    """Scenario: 未指派的正式標記作業也算沒送出."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", held=1, unassigned=1)
    await submit(audit_db, task, 0)

    assert await _refused(audit_db, task, COMPLETE) == [("", "work_not_submitted")]

    await exclude(audit_db, task, 1)
    assert (await _closed(task, COMPLETE))["status"] == "completed"


async def test_before_the_first_submission_only_the_work_is_named(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """The review source of today: nothing is submitted, so nothing awaits a review."""
    task = await add_running_task(audit_client, audit_db, kind="official_run", held=3)

    assert await _refused(audit_db, task, COMPLETE) == [("", "work_not_submitted")]


async def test_a_run_without_any_work_is_not_finished(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, reviews: FixedReviews
) -> None:
    """Scenario: 沒有任何作業不等於完成."""
    task = await add_running_task(audit_client, audit_db, kind="official_run")

    assert await _refused(audit_db, task, COMPLETE) == [
        ("", "work_not_submitted"),
        ("", "reviews_not_final"),
        ("", "disputes_open"),
        ("", "exceptions_open"),
    ]
