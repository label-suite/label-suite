"""Sending a publication again, and publishing a task that has moved on (spec task-publication
"重送得到原本的結果", "任務已經變動時不發布")."""

import uuid
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.statuses import TaskStatus
from tests.support.dataset_source import ScriptedDatasetSource, item_ids
from tests.support.publications import (
    FIRST_ROUND,
    add_ready_task,
    end_round,
    left_behind,
    next_round,
    notes,
    official,
    published,
    send_publication,
    status_records,
    stored_runs,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import stored_task
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def _source(serve_source: Callable[[DatasetItemSource], None]) -> None:
    """Serve a dataset of 100 items."""
    serve_source(ScriptedDatasetSource(item_ids(100)))


async def _state(db: AsyncSession, task_id: uuid.UUID) -> tuple[Any, ...]:
    task = await stored_task(db, task_id)
    return (
        await left_behind(db),
        task.status,
        task.updated_at,
        task.current_run_cycle_id,
        len(await status_records(db, task_id)),
    )


async def test_a_repeat_gets_the_first_result_whatever_happened_since(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-03-S223] Scenario: 重送發布回傳原結果."""
    task = await add_ready_task(audit_client, audit_db)
    key = uuid.uuid4()
    first = await published(task, key=key)

    async def again(expected: dict[str, Any], body: object, used: uuid.UUID) -> None:
        before = await _state(audit_db, task.id)
        response = await send_publication(task.leader, task.id, body, key=used)
        assert response.status_code == 200, response.text
        assert response.json()["data"] == expected
        assert "Location" not in response.headers
        assert response.headers["Cache-Control"] == "private, no-store"
        assert await _state(audit_db, task.id) == before

    await again(first, FIRST_ROUND, key)
    await end_round(audit_db, task.id)
    second_key, official_key = uuid.uuid4(), uuid.uuid4()
    second = await published(task, next_round(1), key=second_key)
    await again(first, FIRST_ROUND, key)
    await end_round(audit_db, task.id)
    last = await published(task, official(2), key=official_key)
    await again(first, FIRST_ROUND, key)
    await again(second, next_round(1), second_key)
    await again(last, official(2), official_key)
    assert last["annotatorsPerItem"] == 1


async def test_a_repeat_after_the_task_went_back_to_draft_publishes_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    task = await add_ready_task(audit_client, audit_db)
    key = uuid.uuid4()
    first = await published(task, key=key)
    await close_current_cycle(audit_db, task.id)

    response = await send_publication(task.leader, task.id, key=key)

    assert (response.status_code, response.json()["data"]) == (200, first)
    assert (await stored_task(audit_db, task.id)).status == "draft"


async def test_the_same_key_with_other_content_is_a_conflict(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 同一個鍵帶不同內容."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    key = uuid.uuid4()
    await published(task, next_round(1), key=key)
    before = await _state(audit_db, task.id)

    for body in (
        next_round(1, notes("CANARY-note")),
        next_round(1, cycle=2),
        official(1),
    ):
        response = await send_publication(task.leader, task.id, body, key=key)
        assert assert_status(response, 409, "TASK_PUBLICATION_CONFLICT")["errors"] is None
        assert "CANARY-note" not in response.text

    assert await _state(audit_db, task.id) == before
    stored = (await stored_runs(audit_db, task.id))[1].round
    assert stored is not None
    assert stored.prior_round_findings == notes()["priorRoundFindings"]


async def test_a_key_belongs_to_its_task(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    first = await add_ready_task(audit_client, audit_db)
    second = await add_ready_task(audit_client, audit_db)
    key = uuid.uuid4()

    await published(first, key=key)
    await published(second, key=key)


@pytest.mark.parametrize(
    ("status", "kind"),
    [
        ("dry_run_in_progress", "dry_run"),
        ("official_run_in_progress", "dry_run"),
        ("completed", "dry_run"),
        ("draft", "official_run"),
        ("dry_run_in_progress", "official_run"),
        ("official_run_in_progress", "official_run"),
        ("completed", "official_run"),
    ],
)
async def test_the_status_must_allow_the_publication(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, status: TaskStatus, kind: str
) -> None:
    """Scenario: 狀態不允許發布."""
    task = await add_ready_task(audit_client, audit_db, status=status)
    latest = None
    if status != "draft":
        await add_trial_round(audit_db, task.id, ended=True, iaa_status="done")
        latest = 1
    before = await _state(audit_db, task.id)
    body = {"kind": kind, "cycleNo": latest, "latestRoundNo": latest, "revisionNotes": None}

    response = await send_publication(task.leader, task.id, body)

    assert assert_status(response, 409, "TASK_PUBLICATION_STATE_CHANGED")["errors"] is None
    assert await _state(audit_db, task.id) == before


@pytest.mark.parametrize("latest", [1, 3, 0, -1, None])
async def test_a_page_that_shows_another_round_does_not_publish(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, latest: int | None
) -> None:
    """Scenario: 畫面上的回合已經過時."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await published(task, next_round(1))
    await end_round(audit_db, task.id)
    before = await _state(audit_db, task.id)

    for body in (next_round(1), official(1)):
        response = await send_publication(task.leader, task.id, {**body, "latestRoundNo": latest})
        assert_status(response, 409, "TASK_PUBLICATION_STATE_CHANGED")

    assert await _state(audit_db, task.id) == before


async def test_a_page_of_an_earlier_cycle_does_not_publish(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 停在前一輪的畫面不能發布: both cycles have an R1, so the cycle has to tell."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await close_current_cycle(audit_db, task.id)
    await published(task)
    await end_round(audit_db, task.id)
    before = await _state(audit_db, task.id)

    for cycle in (1, 3, None):
        for body in (next_round(1), official(1)):
            response = await send_publication(task.leader, task.id, {**body, "cycleNo": cycle})
            assert_status(response, 409, "TASK_PUBLICATION_STATE_CHANGED")

    assert await _state(audit_db, task.id) == before
    assert (await published(task, next_round(1, cycle=2)))["cycleNo"] == 2


async def test_a_task_back_in_draft_publishes_the_first_round_of_a_new_cycle(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 退回過的草稿發布第一個回合."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    await end_round(audit_db, task.id)
    await close_current_cycle(audit_db, task.id)
    before = await _state(audit_db, task.id)

    stale = await send_publication(task.leader, task.id, {**FIRST_ROUND, "cycleNo": 1})

    assert_status(stale, 409, "TASK_PUBLICATION_STATE_CHANGED")
    assert await _state(audit_db, task.id) == before
    data = await published(task)
    assert (data["cycleNo"], data["roundNo"]) == (2, 1)


async def test_a_draft_has_no_latest_round(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    task = await add_ready_task(audit_client, audit_db)

    response = await send_publication(task.leader, task.id, {**FIRST_ROUND, "latestRoundNo": 1})

    assert_status(response, 409, "TASK_PUBLICATION_STATE_CHANGED")
