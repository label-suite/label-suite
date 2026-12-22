"""How the overview tells a cycle's end and a round's agreement (spec task-overview "概覽給出每一輪
怎麼結束", "概覽給出每一回合每種輸出類型的 IAA"; api-contract §getTaskOverview).

Real login and the real route. The rounds are rows unless a test publishes one, which shows that
what publishing freezes is what the overview judges by.
"""

import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.models import TaskAnnotationAssignment, TaskRun, TaskSampleSnapshot
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from tests.conftest import make_test_database_settings
from tests.support.agreement import store_thresholds
from tests.support.annotation_work import WorkRun
from tests.support.browser import Browser
from tests.support.closing import Closer, RunningTask, add_running_task, exclude
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.iaa import RoundCase, round_state, run_task, use_calculator, value, worker_app
from tests.support.lifecycle import closure, send_closure
from tests.support.mail import PublishSpy
from tests.support.publications import (
    ReadyTask,
    add_ready_task,
    overview_path,
    published,
    stored_runs,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import add_result, add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

WAITING = "waiting_iaa_confirmation"
REASON = "標記說明要重寫"


async def _overview(browser: Browser, task_id: uuid.UUID, locale: str = "en") -> dict[str, Any]:
    response = await browser.request(
        "GET", overview_path(task_id), headers={"Accept-Language": locale}
    )
    assert response.status_code == 200, response.text
    assert "Accept-Language" in response.headers["Vary"]
    data: dict[str, Any] = response.json()["data"]
    return data


async def _computed(db: AsyncSession, task: ReadyTask, *values: float | None) -> uuid.UUID:
    """Write an ended round of the task with one value per output type."""
    row = await add_trial_round(db, task.id, ended=True, iaa_status="done")
    await add_result(db, row.round_id, *values)
    return row.round_id


async def _close(task: ReadyTask, body: object) -> str:
    """Close the current cycle through its endpoint; return when it was closed."""
    response = await send_closure(task.leader, task.id, body)
    assert response.status_code == 201, response.text
    closed_at: str = response.json()["data"]["closedAt"]
    return closed_at


async def test_a_task_that_went_back_to_draft_has_two_cycles(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 退回過的任務有兩輪, the same for a project leader and a reviewer."""
    task = await add_ready_task(audit_client, audit_db, status=WAITING)
    await _computed(audit_db, task, 0.9)
    await _computed(audit_db, task, 0.9)
    closed_at = await _close(task, closure(latest=2, reason=REASON))
    await add_trial_round(audit_db, task.id)
    reviewer = await sign_in(audit_client, audit_db, "r@example.com", Role(task.id, "reviewer"))

    data = await _overview(task.leader, task.id)

    assert data["cycles"] == [
        {
            "cycleNo": 1,
            "closedAt": closed_at,
            "closeReason": "returned_to_draft",
            "rejectionReason": REASON,
        },
        {"cycleNo": 2, "closedAt": None, "closeReason": None, "rejectionReason": None},
    ]
    assert [(row["cycleNo"], row["roundNo"]) for row in data["rounds"]] == [(1, 1), (1, 2), (2, 1)]
    seen = await _overview(reviewer, task.id)
    assert (seen["cycles"], seen["rounds"]) == (data["cycles"], data["rounds"])


async def test_only_going_back_to_draft_has_a_reason(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """No reason given is an empty text; a completed cycle has none at all."""
    returned = await add_ready_task(audit_client, audit_db, status=WAITING)
    await _computed(audit_db, returned, 0.9)
    await _close(returned, closure())
    completed = await add_running_task(audit_client, audit_db, kind="official_run", unassigned=1)
    await exclude(audit_db, completed, 0)
    await _close(completed.ready, closure("completed"))

    ends = [
        [(cycle["closeReason"], cycle["rejectionReason"]) for cycle in data["cycles"]]
        for data in (
            await _overview(returned.leader, returned.id),
            await _overview(completed.ready.leader, completed.id),
        )
    ]

    assert ends == [[("returned_to_draft", "")], [("completed", None)]]


OUTPUTS = ("single_label", "entity_recognition", "sequence_tagging", "free_text")
"""Reached, below, a metric without a default threshold, and no automatic metric."""


@pytest.mark.parametrize(
    ("locale", "names"),
    [
        ("zh-TW", ["單一標籤", "實體辨識", "序列標註", "自由文字"]),
        ("en", ["Single Label", "Entity Recognition", "Sequence Tagging", "Free Text"]),
    ],
)
async def test_every_output_type_is_told_in_the_language_of_the_request(
    client: httpx.AsyncClient, account_db: AsyncSession, locale: str, names: list[str]
) -> None:
    """The names come from the platform list; everything else is the same in both languages."""
    task = await add_ready_task(client, account_db, status=WAITING, outputs=OUTPUTS)
    await _computed(account_db, task, 0.84, 0.71, 0.5, None)

    (trial,) = (await _overview(task.leader, task.id, locale))["rounds"]

    assert trial["iaaStatus"] == "computed"
    agreement = trial["agreement"]
    assert [output.pop("name") for output in agreement["outputs"]] == names
    assert agreement == {
        "result": "failed",
        "metCount": 1,
        "thresholdCount": 2,
        "outputs": [
            _output("single_label", "computed", 0.84, 0.8, True),
            _output("entity_recognition", "computed", 0.71, 0.8, False),
            _output("sequence_tagging", "computed", 0.5, None, None),
            _output("free_text", "not_measured", None, None, None),
        ],
    }


def _output(
    key: str, status: str, value: float | None, threshold: float | None, met: bool | None
) -> dict[str, Any]:
    return {
        "outputType": key,
        "status": status,
        "value": value,
        "std": None,
        "threshold": threshold,
        "met": met,
    }


@pytest.fixture
def shorter_list(app: FastAPI) -> Iterator[None]:
    """Serve a platform list without the types of the test tasks."""
    catalog = OutputTypeCatalog.from_entries(
        [
            {
                "key": "alpha",
                "group": "single",
                "name": {"zh-TW": "甲", "en": "Alpha"},
                "iaa_metric": None,
            }
        ]
    )
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides[get_output_type_catalog] = lambda: catalog
    yield
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_type_catalog, None)


@pytest.mark.usefixtures("shorter_list")
async def test_a_type_the_platform_no_longer_lists_keeps_its_result(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """It goes by its key; what its publication froze still judges it."""
    task = await add_ready_task(client, account_db, status=WAITING)
    await _computed(account_db, task, 0.84)

    (trial,) = (await _overview(task.leader, task.id))["rounds"]

    assert trial["agreement"]["result"] == "passed"
    (output,) = trial["agreement"]["outputs"]
    assert (output["name"], output["threshold"]) == ("single_label", 0.8)


async def test_a_new_threshold_leaves_an_earlier_round_as_it_was(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 改門檻不影響舊回合."""
    task = await add_ready_task(client, account_db, status=WAITING)
    await _computed(account_db, task, 0.76)
    await close_current_cycle(account_db, task.id)
    await store_thresholds(account_db, task.id, {"single_label": 0.7})
    await _computed(account_db, task, 0.76)

    rounds = (await _overview(task.leader, task.id))["rounds"]

    assert [
        (row["agreement"]["result"], row["agreement"]["outputs"][0]["threshold"]) for row in rounds
    ] == [("failed", 0.8), ("passed", 0.7)]


async def test_a_round_that_is_not_computed_has_no_agreement(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒算完的回合沒有結果."""
    task = await add_ready_task(client, account_db, status="dry_run_in_progress")
    await add_trial_round(account_db, task.id, ended=True, iaa_status="pending")
    await add_trial_round(account_db, task.id, ended=True, iaa_status="failed")
    await add_trial_round(account_db, task.id)

    rounds = (await _overview(task.leader, task.id))["rounds"]

    assert [(row["iaaStatus"], row["agreement"]) for row in rounds] == [
        ("pending", None),
        ("failed", None),
        (None, None),
    ]


async def test_a_type_the_publication_did_not_freeze_fails_the_reading(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Broken data is an error, never a round that "cannot be determined"."""
    outputs = ("single_label", "entity_recognition")
    task = await add_ready_task(client, account_db, status=WAITING, outputs=outputs)
    round_id = await _computed(account_db, task, 0.9, 0.9)
    snapshot = select(TaskRun.sample_snapshot_id).where(TaskRun.trial_round_id == round_id)
    stored = await account_db.scalar(
        select(TaskSampleSnapshot.target_agreement_overrides).where(
            TaskSampleSnapshot.id == snapshot.scalar_subquery()
        )
    )
    assert stored is not None
    await account_db.execute(
        update(TaskSampleSnapshot)
        .where(TaskSampleSnapshot.id == snapshot.scalar_subquery())
        .values(target_agreement_overrides={"single_label": stored["single_label"]})
    )
    await account_db.commit()

    response = await task.leader.request("GET", overview_path(task.id))

    assert_status(response, 500, "INTERNAL_ERROR")
    assert "entity_recognition" not in response.text


async def _published_round(
    client: httpx.AsyncClient, db: AsyncSession, serve: Callable[[DatasetItemSource], None]
) -> RunningTask:
    """Publish R1 of one item through its endpoint; one slot is left, the others are excluded."""
    serve(ScriptedDatasetSource(item_ids(100)))
    ready = await add_ready_task(client, db, sampling_value=1, overrides={"single_label": 0.82})
    await published(ready)
    (stored,) = await stored_runs(db, ready.id)
    assert stored.round is not None
    slots = await _slots(db, stored.run.id)
    work = WorkRun(ready.id, stored.cycle.id, stored.run.id)
    running = RunningTask(ready, "dry_run", stored.round.id, work, slots)
    for slot in range(1, len(slots)):
        await exclude(db, running, slot)
    return running


async def _slots(db: AsyncSession, run_id: uuid.UUID) -> tuple[uuid.UUID, ...]:
    slot = TaskAnnotationAssignment
    found = await db.scalars(select(slot.id).where(slot.task_run_id == run_id))
    return tuple(found)


async def test_from_the_end_of_a_round_to_its_agreement(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    serve_source: Callable[[DatasetItemSource], None],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 從試標完成到算完, as the overview tells it; R1 is published for real."""
    PublishSpy().install(monkeypatch)
    use_calculator(monkeypatch, value(0.8231))
    task = await _published_round(audit_client, audit_db, serve_source)
    leader = task.ready.leader
    assert (await _overview(leader, task.id))["rounds"][0]["iaaStatus"] is None

    with worker_app(make_test_database_settings(tmp_path)) as celery_app:
        closer = await Closer.of(migrated_engine, celery_app, task)
        await closer.exclude(0)
        waiting = await _overview(leader, task.id)
        case = RoundCase(task.id, task.round_id, task.work.run_id, closer.membership_id)
        run_task(celery_app, (await round_state(audit_db, case)).job.id)
    computed = await _overview(leader, task.id)

    assert (waiting["status"], waiting["progress"]) == (WAITING, None)
    assert (waiting["rounds"][0]["iaaStatus"], waiting["rounds"][0]["agreement"]) == (
        "pending",
        None,
    )
    assert computed["status"] == WAITING
    agreement = computed["rounds"][0]["agreement"]
    assert (agreement["result"], agreement["metCount"], agreement["thresholdCount"]) == (
        "passed",
        1,
        1,
    )
    (output,) = agreement["outputs"]
    assert (output["value"], output["threshold"], output["met"]) == (0.8231, 0.82, True)
