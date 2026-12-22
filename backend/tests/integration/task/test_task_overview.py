"""``getTaskOverview`` answers a granted caller (spec task-overview "讀取概覽只給專案負責人與
審核員", "概覽給出現在可以走的發布與條件"; api-contract §getTaskOverview).

Real login, real authorization and the real matrix. The rounds are written the way
publishing leaves them; the dataset comes from a source the tests control.
"""

import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetBlockReason, DatasetItemSource
from app.modules.task.statuses import TaskStatus
from tests.support.browser import Browser
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.publications import ReadyTask, add_ready_task, overview_path
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import add_result, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

Serve = Callable[[DatasetItemSource], None]
ENDED_TEXT = "2026-12-20T08:00:00.000Z"
WAITING: TaskStatus = "waiting_iaa_confirmation"


async def _read(browser: Browser, task_id: uuid.UUID) -> dict[str, Any]:
    response = await browser.request("GET", overview_path(task_id))
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    data: dict[str, Any] = response.json()["data"]
    return data


@pytest.fixture
def source(serve_source: Serve) -> ScriptedDatasetSource:
    """Serve a dataset of 100 items."""
    scripted = ScriptedDatasetSource(item_ids(100))
    serve_source(scripted)
    return scripted


async def _round(
    db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource, **values: Any
) -> uuid.UUID:
    values = {"item_count": 20, "per_item": 3, "ended": True, "iaa_status": "done"} | values
    row = await add_trial_round(db, task.id, dataset_version_id=source.version_id, **values)
    return row.round_id


async def test_a_reviewer_reads_everything_but_what_only_a_leader_acts_on(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 審核員讀概覽沒有發布條件."""
    task = await add_ready_task(client, account_db, status=WAITING)
    round_id = await _round(account_db, task, source)
    await add_result(account_db, round_id, None)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    data = await _read(reviewer, task.id)
    leader = await _read(task.leader, task.id)

    assert {**leader, "progress": None, "publications": None} == data
    assert [option["kind"] for option in leader["publications"]] == ["official_run", "dry_run"]
    assert isinstance(data.pop("cycles"), list)
    (trial,) = data["rounds"]
    assert "agreement" in trial
    del trial["agreement"]
    assert data == {
        "status": WAITING,
        "currentCycleNo": 1,
        "currentRoundNo": 1,
        "nextRoundNo": 2,
        "totalItemCount": 100,
        "usedTrialItemCount": 20,
        "officialPoolItemCount": 80,
        "rounds": [
            {
                "cycleNo": 1,
                "roundNo": 1,
                "itemCount": 20,
                "annotatorsPerItem": 3,
                "completedAt": ENDED_TEXT,
                "iaaStatus": "uncomputable",
            }
        ],
        "progress": None,
        "publications": None,
    }


async def test_a_draft_lists_what_its_first_round_needs(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 草稿的發布條件."""
    task = await add_ready_task(client, account_db, annotators=2, reviewers=1, arbiters=0)

    data = await _read(task.leader, task.id)

    assert data == {
        "status": "draft",
        "currentCycleNo": None,
        "currentRoundNo": None,
        "nextRoundNo": 1,
        "totalItemCount": 100,
        "usedTrialItemCount": None,
        "officialPoolItemCount": None,
        "cycles": [],
        "rounds": [],
        "progress": None,
        "publications": [
            {
                "kind": "dry_run",
                "itemCount": 20,
                "revisionNotesRequired": False,
                "arbiterMissing": True,
                "canPublish": False,
                "conditions": [
                    {"key": "annotators", "met": False, "required": 3, "actual": 2},
                    {"key": "reviewers", "met": True, "required": 1, "actual": 1},
                    {"key": "nonArbiterReviewers", "met": True, "required": 1, "actual": 1},
                    {
                        "key": "officialPoolAfterSampling",
                        "met": True,
                        "required": 20,
                        "actual": 99,
                    },
                ],
            }
        ],
    }


async def test_awaiting_confirmation_offers_the_official_run_and_the_next_round(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(client, account_db, status=WAITING)
    await _round(account_db, task, source)

    official, dry = (await _read(task.leader, task.id))["publications"]

    assert (official["kind"], official["itemCount"], official["canPublish"]) == (
        "official_run",
        80,
        True,
    )
    assert (official["revisionNotesRequired"], official["arbiterMissing"]) == (False, False)
    assert [c["key"] for c in official["conditions"]][-2:] == ["officialPool", "iaaComputed"]
    assert (dry["kind"], dry["itemCount"], dry["canPublish"]) == ("dry_run", 20, True)
    assert dry["revisionNotesRequired"] is True
    assert dry["conditions"][-1] == {
        "key": "iaaComputed",
        "met": True,
        "required": None,
        "actual": None,
    }


@pytest.mark.parametrize(
    ("status", "next_round"),
    [
        ("dry_run_in_progress", 2),
        ("official_run_in_progress", None),
        ("completed", None),
    ],
)
async def test_the_other_statuses_offer_nothing_and_keep_the_pool(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    source: ScriptedDatasetSource,
    status: TaskStatus,
    next_round: int | None,
) -> None:
    task = await add_ready_task(client, account_db, status=status)
    await _round(account_db, task, source)

    data = await _read(task.leader, task.id)

    assert data["publications"] == []
    assert (data["currentCycleNo"], data["currentRoundNo"], data["nextRoundNo"]) == (
        1,
        1,
        next_round,
    )
    assert (data["usedTrialItemCount"], data["officialPoolItemCount"]) == (20, 80)


async def test_an_earlier_cycle_stays_listed_and_its_items_are_not_used(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(client, account_db, status=WAITING)
    await _round(account_db, task, source, item_count=30)
    await _round(account_db, task, source, item_count=5)
    await close_current_cycle(account_db, task.id)
    draft = await _read(task.leader, task.id)
    await _round(account_db, task, source, item_count=20)

    data = await _read(task.leader, task.id)

    assert (draft["status"], draft["currentCycleNo"], draft["nextRoundNo"]) == ("draft", None, 1)
    assert (draft["usedTrialItemCount"], len(draft["rounds"])) == (None, 2)
    assert [(r["cycleNo"], r["roundNo"], r["itemCount"]) for r in data["rounds"]] == [
        (1, 1, 30),
        (1, 2, 5),
        (2, 1, 20),
    ]
    assert (data["currentCycleNo"], data["currentRoundNo"]) == (2, 1)
    assert (data["usedTrialItemCount"], data["officialPoolItemCount"]) == (20, 80)


@pytest.mark.parametrize("status", ["draft", WAITING])
async def test_without_a_dataset_the_counts_are_unknown(
    client: httpx.AsyncClient, account_db: AsyncSession, status: TaskStatus
) -> None:
    """Scenario: 沒有來源時不能發布 (the overview; no source is served)."""
    task = await add_ready_task(client, account_db, status=status)
    if status != "draft":
        await add_trial_round(account_db, task.id, item_count=20, ended=True, iaa_status="done")

    data = await _read(task.leader, task.id)

    assert (data["totalItemCount"], data["officialPoolItemCount"]) == (None, None)
    pools = {
        condition["key"]: (condition["met"], condition["actual"])
        for option in data["publications"]
        for condition in option["conditions"]
        if condition["key"].startswith("officialPool")
    }
    assert pools["officialPoolAfterSampling"] == (False, None)
    if status != "draft":
        assert data["publications"][0]["itemCount"] is None
        assert pools["officialPool"] == (False, None)


@pytest.mark.parametrize("reason", ["not_sealed", "withdrawn", "incomplete_records"])
async def test_a_dataset_that_is_not_ready_says_only_that(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    source: ScriptedDatasetSource,
    reason: DatasetBlockReason,
) -> None:
    """Scenario: 資料集還沒準備好 (the overview)."""
    source.block_reason = reason
    task = await add_ready_task(client, account_db)

    response = await task.leader.request("GET", overview_path(task.id))

    (option,) = response.json()["data"]["publications"]
    assert option["canPublish"] is False
    assert [c for c in option["conditions"] if not c["met"]] == [
        {"key": "datasetReady", "met": False, "required": None, "actual": None}
    ]
    assert reason not in response.text


async def test_each_round_says_how_far_its_computation_is(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(client, account_db, status=WAITING)
    none_computed = await _round(account_db, task, source, item_count=1)
    one_computed = await _round(account_db, task, source, item_count=1)
    await _round(account_db, task, source, item_count=1, iaa_status="failed")
    await _round(account_db, task, source, item_count=1, iaa_status="pending")
    await _round(account_db, task, source, item_count=1, iaa_status="pending", ended=False)
    await add_result(account_db, none_computed, None, None)
    await add_result(account_db, one_computed, None, 0.0)

    rounds = (await _read(task.leader, task.id))["rounds"]

    assert [(r["iaaStatus"], r["completedAt"]) for r in rounds] == [
        ("uncomputable", ENDED_TEXT),
        ("computed", ENDED_TEXT),
        ("failed", ENDED_TEXT),
        ("pending", ENDED_TEXT),
        (None, None),
    ]


@contextmanager
def _selects() -> Iterator[list[str]]:
    """Collect every statement the app sends for a request."""
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(statement)

    event.listen(Engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(Engine, "before_cursor_execute", record)


async def test_the_number_of_statements_does_not_grow_with_the_rounds(
    client: httpx.AsyncClient, account_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(client, account_db, status=WAITING)
    await _round(account_db, task, source, item_count=1)
    with _selects() as few:
        await _read(task.leader, task.id)
    for _ in range(6):
        await _round(account_db, task, source, item_count=1)
    with _selects() as many:
        await _read(task.leader, task.id)

    assert len(many) == len(few)
    assert sum("task_trial_round" in statement for statement in many) == 2
