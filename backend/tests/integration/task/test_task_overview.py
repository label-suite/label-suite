"""``getTaskOverview`` answers a granted caller (spec task-overview "讀取概覽只給專案負責人與
審核員", "概覽給出現在可以走的發布與條件"; api-contract §getTaskOverview).

Real login, real authorization and the real matrix. The rounds are written the way
publishing leaves them; the dataset is imported and bound to the task.
"""

import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

import httpx
import pytest
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.modules.task.dataset_items import DatasetBlockReason, DatasetItemSource
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.service import TaskOverviewService
from app.modules.task.service.dataset_sources import BoundDatasetSource
from app.modules.task.statuses import TaskStatus
from tests.support.browser import Browser
from tests.support.dataset_source import ScriptedDatasetSource
from tests.support.publications import (
    ReadyTask,
    add_ready_task,
    close_account,
    overview_path,
)
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import (
    add_official_run,
    add_result,
    add_trial_round,
    close_current_cycle,
)

pytestmark = pytest.mark.integration

Serve = Callable[[DatasetItemSource], None]
ENDED_TEXT = "2026-12-20T08:00:00.000Z"
WAITING: TaskStatus = "waiting_iaa_confirmation"


async def _read(browser: Browser, task_id: uuid.UUID) -> dict[str, Any]:
    response = await browser.request(
        "GET", overview_path(task_id), headers={"Accept-Language": "en"}
    )
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]
    data: dict[str, Any] = response.json()["data"]
    return data


@pytest.fixture
def source(serve_source: Serve) -> ScriptedDatasetSource:
    """Serve every task its own dataset, with the reason a test sets."""
    scripted = ScriptedDatasetSource()
    serve_source(scripted)
    return scripted


async def _round(db: AsyncSession, task: ReadyTask, **values: Any) -> uuid.UUID:
    values = {"item_count": 20, "per_item": 3, "ended": True, "iaa_status": "done"} | values
    row = await add_trial_round(db, task.id, **values)
    return row.round_id


async def test_a_reviewer_reads_everything_but_what_only_a_leader_acts_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 審核員讀概覽沒有發布條件."""
    task = await add_ready_task(client, account_db, status=WAITING)
    round_id = await _round(account_db, task)
    await add_result(account_db, round_id, None)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    data = await _read(reviewer, task.id)
    leader = await _read(task.leader, task.id)

    assert {**leader, "progress": None, "publications": None} == data
    assert [option["kind"] for option in leader["publications"]] == ["official_run", "dry_run"]
    assert data == {
        "status": WAITING,
        "currentCycleNo": 1,
        "currentRoundNo": 1,
        "nextRoundNo": 2,
        "totalItemCount": 100,
        "usedTrialItemCount": 20,
        "officialPoolItemCount": 80,
        "cycles": [{"cycleNo": 1, "closedAt": None, "closeReason": None, "rejectionReason": None}],
        "rounds": [
            {
                "cycleNo": 1,
                "roundNo": 1,
                "itemCount": 20,
                "annotatorsPerItem": 3,
                "completedAt": ENDED_TEXT,
                "iaaStatus": "uncomputable",
                "agreement": {
                    "result": "undetermined",
                    "metCount": 0,
                    "thresholdCount": 1,
                    "outputs": [
                        {
                            "outputType": "single_label",
                            "name": "Single Label",
                            "status": "uncomputable",
                            "value": None,
                            "std": None,
                            "threshold": 0.8,
                            "met": None,
                        }
                    ],
                },
            }
        ],
        "progress": None,
        "publications": None,
    }


async def test_a_draft_lists_what_its_first_round_needs(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 草稿的發布條件; 還沒發布過的任務沒有輪次."""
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
                "unselectedReviewerCount": 0,
                "singleAnnotator": False,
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


async def test_an_arbiter_with_a_disabled_account_brings_no_warning_and_no_obstacle(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await add_ready_task(client, account_db, reviewers=1, arbiters=1)
    await close_account(account_db, task.reviewers[1])

    (option,) = (await _read(task.leader, task.id))["publications"]

    assert (option["arbiterMissing"], option["canPublish"]) == (False, True)
    assert [c["actual"] for c in option["conditions"][1:3]] == [1, 1]


async def test_both_publications_name_the_same_unselected_reviewers_to_the_leader_only(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 等待 IAA 確認的兩項人數相同; 沒有專案負責人角色的人拿不到人數 (the reviewer)."""
    task = await add_ready_task(client, account_db, status=WAITING, reviewers=0, arbiters=0)
    await _round(account_db, task)
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))

    options = (await _read(task.leader, task.id))["publications"]
    response = await reviewer.request("GET", overview_path(task.id))

    assert [(o["kind"], o["unselectedReviewerCount"], o["canPublish"]) for o in options] == [
        ("official_run", 1, False),
        ("dry_run", 1, False),
    ]
    assert response.status_code == 200
    assert response.json()["data"]["publications"] is None
    assert "unselectedReviewerCount" not in response.text
    assert "singleAnnotator" not in response.text


async def test_awaiting_confirmation_offers_the_official_run_and_the_next_round(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await add_ready_task(client, account_db, status=WAITING)
    await _round(account_db, task)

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
    status: TaskStatus,
    next_round: int | None,
) -> None:
    task = await add_ready_task(client, account_db, status=status)
    await _round(account_db, task)

    data = await _read(task.leader, task.id)

    assert data["publications"] == []
    assert (data["currentCycleNo"], data["currentRoundNo"], data["nextRoundNo"]) == (
        1,
        1,
        next_round,
    )
    assert (data["usedTrialItemCount"], data["officialPoolItemCount"]) == (20, 80)


async def test_an_earlier_cycle_stays_listed_and_its_items_are_not_used(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    task = await add_ready_task(client, account_db, status=WAITING)
    await _round(account_db, task, item_count=30)
    await _round(account_db, task, item_count=5)
    await close_current_cycle(account_db, task.id)
    draft = await _read(task.leader, task.id)
    await _round(account_db, task, item_count=20)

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
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    source: ScriptedDatasetSource,
    status: TaskStatus,
) -> None:
    """Scenario: 沒有來源時不能發布 (the overview)."""
    if status == "draft":
        task = await add_ready_task(client, account_db, status=status, rows=None)
    else:
        task = await add_ready_task(client, account_db, status=status)
        await _round(account_db, task)
        source.missing = True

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
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    outputs = ("single_label", "entity_recognition")
    task = await add_ready_task(client, account_db, status=WAITING, outputs=outputs)
    none_computed = await _round(account_db, task, item_count=1)
    one_computed = await _round(account_db, task, item_count=1)
    await _round(account_db, task, item_count=1, iaa_status="failed")
    await _round(account_db, task, item_count=1, iaa_status="pending")
    await _round(account_db, task, item_count=1, iaa_status="pending", ended=False)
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
def _statements() -> Iterator[list[str]]:
    """Collect every statement the app sends for a request."""
    seen: list[str] = []

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(statement)

    event.listen(Engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(Engine, "before_cursor_execute", record)


def _grant(task: ReadyTask) -> AccessGrant:
    """Return the grant of a project leader, so only the overview's own reads are counted."""
    return AccessGrant(
        principal=Principal(user_id=uuid.uuid4(), session_id=uuid.uuid4(), role="user"),
        key="task.detail.view",
        task_id=task.id,
        task_roles=frozenset({"project_leader"}),
        effective_roles=frozenset({"project_leader"}),
        acting_role=None,
        matrix_version=1,
    )


@pytest.mark.parametrize(
    ("status", "reads"),
    [
        ("draft", 8),
        ("dry_run_in_progress", 6),
        (WAITING, 7),
        ("official_run_in_progress", 6),
        ("completed", 4),
    ],
)
async def test_the_number_of_statements_is_fixed_for_each_status(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    status: TaskStatus,
    reads: int,
) -> None:
    """One of them reads the dataset; a draft first looks up which one it is bound to."""
    task = await add_ready_task(client, account_db, status=status)
    round_id = await _round(account_db, task, item_count=1)
    await add_official_run(account_db, task.id, round_id=round_id)
    if status == "draft":
        await close_current_cycle(account_db, task.id)
    service = TaskOverviewService(
        account_db, source=BoundDatasetSource(), catalog=OUTPUT_TYPE_CATALOG
    )

    async def read() -> int:
        with _statements() as seen:
            data = await service.get(_grant(task), "en")
        assert data.status == status
        return sum(" FROM " in " ".join(statement.split()) for statement in seen)

    few = await read()
    for _ in range(6):
        await _round(account_db, task, item_count=1)
        if status == "draft":
            await close_current_cycle(account_db, task.id)
    many = await read()

    assert (few, many) == (reads, reads)
