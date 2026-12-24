"""Publications whose notes or conditions are not met (spec task-publication; dataset-item-source
"沒有資料集的任務不能發布", "來源前後不一致時不發布").

Every refusal is checked the same way: the codes, a body without a count, a name or the text
sent, and a task exactly as it was. The conditions are the ones the overview shows, so the
last group sends the same gap to both endpoints and compares them.
"""

import json
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetBlockReason, DatasetItemSource
from app.modules.task.models import (
    Task,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskTrialRound,
)
from tests.support.browser import Browser
from tests.support.dataset_source import ScriptedDatasetSource
from tests.support.publications import (
    FIRST_ROUND,
    LeftBehind,
    ReadyTask,
    add_ready_task,
    close_account,
    end_round,
    left_behind,
    next_round,
    notes,
    official,
    overview_path,
    published,
    send_publication,
    status_records,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import stored_task
from tests.support.task_members import status_path
from tests.support.task_settings import send

pytestmark = pytest.mark.integration

Serve = Callable[[DatasetItemSource], None]
FINDINGS = "revisionNotes.priorRoundFindings"
SUMMARY = "revisionNotes.guidelineChangeSummary"
REASON = "revisionNotes.noChangeReason"


@pytest.fixture
def source(serve_source: Serve) -> ScriptedDatasetSource:
    """Serve every task its own dataset, with the faults a test sets."""
    scripted = ScriptedDatasetSource()
    serve_source(scripted)
    return scripted


async def _state(db: AsyncSession, task_id: uuid.UUID) -> tuple[Any, ...]:
    """Return everything a refusal must leave alone."""
    rows: LeftBehind = await left_behind(db)
    task = await stored_task(db, task_id)
    computed = await db.scalars(
        select(TaskTrialRound.iaa_computation_status)
        .where(TaskTrialRound.task_id == task_id)
        .order_by(TaskTrialRound.round_no)
    )
    records = len(await status_records(db, task_id))
    return (
        rows,
        task.status,
        task.updated_at,
        task.current_run_cycle_id,
        tuple(computed),
        records,
    )


async def _refused(db: AsyncSession, task: ReadyTask, body: object) -> list[tuple[str, str]]:
    """Publish, assert a refusal that changed nothing, and return its fields and codes."""
    before = await _state(db, task.id)
    response = await send_publication(task.leader, task.id, body)
    envelope = assert_status(response, 400, "TASK_PUBLICATION_INVALID")
    assert await _state(db, task.id) == before
    assert {error["location"] for error in envelope["errors"]} == {"body"}
    said = json.dumps([envelope["message"], [error["message"] for error in envelope["errors"]]])
    assert not any(character.isdigit() for character in said)
    assert "CANARY-note" not in response.text
    return [(error["field"], error["code"]) for error in envelope["errors"]]


async def _waiting(
    client: httpx.AsyncClient, db: AsyncSession, *, iaa_status: str = "done", **values: Any
) -> ReadyTask:
    """Return a task whose R1 was published and has ended."""
    task = await add_ready_task(client, db, **values)
    await published(task)
    await end_round(db, task.id, iaa_status=iaa_status)
    return task


async def _disable(db: AsyncSession, membership_id: uuid.UUID) -> None:
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == membership_id)
        .values(membership_status="disabled")
    )
    await db.commit()


# --- 資料池 -----------------------------------------------------------------------------


async def test_a_dry_run_may_not_eat_up_the_official_pool(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 試標不得吃光正式標記池 (the API half of 03-03-S217)."""
    task = await _waiting(audit_client, audit_db, sampling_value=99)
    await audit_db.execute(update(Task).where(Task.id == task.id).values(sampling_value=1))
    await audit_db.commit()

    assert await _refused(audit_db, task, next_round(1)) == [("", "official_pool_short")]


async def test_an_empty_pool_stops_the_official_run_even_when_the_button_is_bypassed(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S221] Scenario: 繞過按鈕直接發布也失敗; 正式池為 0 擋下發布; 資料池不足與
    IAA 分開講."""
    task = await _waiting(audit_client, audit_db)
    source.item_count = 20

    assert await _refused(audit_db, task, official(1)) == [("", "official_pool_short")]


# --- 人數 -------------------------------------------------------------------------------


async def test_too_few_annotators_stop_a_publication(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 標記員人數不足擋下發布 (the API half of 03-03-S311)."""
    task = await add_ready_task(audit_client, audit_db, annotators=2)

    assert await _refused(audit_db, task, FIRST_ROUND) == [("", "annotators_short")]


async def test_no_reviewer_stops_a_publication(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 審核員不足一位擋下發布 (the API half of 03-03-S312)."""
    task = await add_ready_task(audit_client, audit_db, reviewers=0, arbiters=0)

    assert await _refused(audit_db, task, FIRST_ROUND) == [
        ("", "reviewers_short"),
        ("", "non_arbiter_reviewers_short"),
    ]


async def test_the_team_is_counted_as_it_is_now(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S263] Scenario: 人數檢查看的是現在還在不在."""
    task = await add_ready_task(audit_client, audit_db)
    response = await send(
        task.leader, "PUT", status_path(task.id, task.annotators[1]), {"status": "disabled"}
    )
    assert response.status_code == 200, response.text

    assert await _refused(audit_db, task, FIRST_ROUND) == [("", "annotators_short")]


async def test_only_arbiters_left_stop_a_publication(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """[03-03-S313] Scenario: 發布時非仲裁者的審核員歸零."""
    task = await add_ready_task(audit_client, audit_db, reviewers=1, arbiters=1)
    await _disable(audit_db, task.reviewers[0])

    assert await _refused(audit_db, task, FIRST_ROUND) == [("", "non_arbiter_reviewers_short")]


async def test_a_missing_arbiter_does_not_stop_a_publication(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    task = await add_ready_task(audit_client, audit_db, reviewers=1, arbiters=0)

    assert (await published(task))["roundNo"] == 1


SAME_WORDS = ("account", "disabled", "deleted")
"""What a refusal over a platform account must not say."""


@pytest.mark.parametrize("account", ["disabled", "deleted", "disabled, before the official run"])
async def test_a_reviewer_whose_account_cannot_be_used_is_not_counted(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    account: str,
) -> None:
    """Scenario: 帳號已停用的審核員不算在發布檢查裡, (2) to (4); only the arbiter is left."""
    if account.endswith("official run"):
        task, body = await _waiting(audit_client, audit_db), official(1)
    else:
        task, body = await add_ready_task(audit_client, audit_db), dict(FIRST_ROUND)
    await close_account(audit_db, task.reviewers[0], deleted=account == "deleted")

    assert await _refused(audit_db, task, body) == [("", "non_arbiter_reviewers_short")]
    refusal = (await send_publication(task.leader, task.id, body)).text
    assert not any(word in refusal.lower() for word in SAME_WORDS)


async def test_the_same_roster_with_usable_accounts_is_published(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 帳號已停用的審核員不算在發布檢查裡, (1)."""
    task = await add_ready_task(audit_client, audit_db, reviewers=1, arbiters=1)

    assert (await published(task))["roundNo"] == 1


@pytest.mark.parametrize(
    ("arbiters", "closed", "codes"),
    [
        pytest.param(0, (1,), [], id="one of two"),
        pytest.param(
            0, (0, 1), ["reviewers_short", "non_arbiter_reviewers_short"], id="both of them"
        ),
        pytest.param(1, (1,), [], id="the arbiter"),
    ],
)
async def test_disabled_accounts_are_taken_off_the_reviewers(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    arbiters: int,
    closed: tuple[int, ...],
    codes: list[str],
) -> None:
    """Scenario: 帳號停用的審核員不算人數; the overview says the same as the publication."""
    task = await add_ready_task(audit_client, audit_db, reviewers=2 - arbiters, arbiters=arbiters)
    for position in closed:
        await close_account(audit_db, task.reviewers[position])

    assert await _unmet(task.leader, task.id, "dry_run") == codes
    if codes:
        assert await _refused(audit_db, task, FIRST_ROUND) == [("", code) for code in codes]
    else:
        assert (await published(task))["roundNo"] == 1


async def test_an_annotator_whose_account_is_disabled_still_counts(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 帳號停用的標記員照舊算人數."""
    task = await add_ready_task(audit_client, audit_db, annotators=3)
    await close_account(audit_db, task.annotators[1])

    assert (await published(task))["roundNo"] == 1


# --- 最新回合的計算 ---------------------------------------------------------------------


@pytest.mark.parametrize("iaa_status", ["pending", "failed"])
async def test_an_uncomputed_round_stops_both_publications(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    iaa_status: str,
) -> None:
    """Scenario: 還在算或算失敗時擋下發布."""
    task = await _waiting(audit_client, audit_db, iaa_status=iaa_status)

    assert await _refused(audit_db, task, next_round(1)) == [("", "iaa_not_computed")]
    assert await _refused(audit_db, task, official(1)) == [("", "iaa_not_computed")]


async def test_a_round_without_any_value_does_not_stop_the_official_run(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 算完但沒有數值時可以發布."""
    task = await _waiting(audit_client, audit_db)

    assert (await published(task, official(1)))["itemCount"] == 80


# --- 修訂紀錄 ---------------------------------------------------------------------------


async def test_a_second_round_needs_its_notes(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenarios: 第二回合起要填修訂紀錄; 勾未變更仍要填理由; 修訂紀錄的其他錯誤 (the API halves
    of 03-03-S211 and S213)."""
    task = await _waiting(audit_client, audit_db)
    missing = {"kind": "dry_run", "cycleNo": 1, "latestRoundNo": 1, "revisionNotes": None}

    assert await _refused(audit_db, task, missing) == [
        (FINDINGS, "note_required"),
        (SUMMARY, "note_required"),
    ]
    cases: list[tuple[dict[str, str | None], tuple[str, str]]] = [
        (notes(reason="   "), (REASON, "note_required")),
        (notes(findings="CANARY-note".ljust(10_001, "字")), (FINDINGS, "too_long")),
        (notes(summary="CANARY-note\x00", reason=None), (SUMMARY, "invalid_characters")),
        (notes(summary="CANARY-note"), (REASON, "note_not_allowed")),
    ]
    for revision, expected in cases:
        assert await _refused(audit_db, task, next_round(1, revision)) == [expected]


async def test_the_first_round_and_the_official_run_refuse_notes(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    draft = await add_ready_task(audit_client, audit_db)
    waiting = await _waiting(audit_client, audit_db)
    sent = notes(findings="CANARY-note")

    assert await _refused(audit_db, draft, {**FIRST_ROUND, "revisionNotes": sent}) == [
        ("revisionNotes", "note_not_allowed")
    ]
    assert await _refused(audit_db, waiting, {**official(1), "revisionNotes": sent}) == [
        ("revisionNotes", "note_not_allowed")
    ]


async def test_notes_team_and_pool_are_listed_at_once(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 同時缺修訂紀錄、標記員與資料池."""
    task = await _waiting(audit_client, audit_db)
    await _disable(audit_db, task.annotators[0])
    source.item_count = 40
    body = {"kind": "dry_run", "cycleNo": 1, "latestRoundNo": 1, "revisionNotes": None}

    assert await _refused(audit_db, task, body) == [
        (FINDINGS, "note_required"),
        (SUMMARY, "note_required"),
        ("", "annotators_short"),
        ("", "official_pool_short"),
    ]


# --- 資料集 -----------------------------------------------------------------------------


async def test_a_dataset_that_is_not_ready_never_says_why(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, source: ScriptedDatasetSource
) -> None:
    """Scenario: 資料集還沒準備好; a missing answer is in test_task_publication_answer_gaps."""
    task = await add_ready_task(audit_client, audit_db)
    reasons: tuple[DatasetBlockReason, ...] = ("not_sealed", "withdrawn")
    bodies = []
    for reason in reasons:
        source.block_reason = reason
        assert await _refused(audit_db, task, FIRST_ROUND) == [("", "dataset_not_ready")]
        body = (await send_publication(task.leader, task.id)).json()
        bodies.append({k: v for k, v in body.items() if k not in {"traceId", "timestamp"}})
        assert reason not in str(body)

    assert bodies[0] == bodies[1]


@pytest.mark.parametrize("fault", ["a repeated item", "one item short"])
async def test_items_that_do_not_match_the_count_are_a_server_fault(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    fault: str,
) -> None:
    """Scenario: 識別碼重複或少一筆."""
    task = await add_ready_task(audit_client, audit_db)
    items = list(task.items)
    source.items = [*items[:99], items[0]] if fault == "a repeated item" else items[:99]
    before = await _state(audit_db, task.id)

    response = await send_publication(task.leader, task.id)

    assert_status(response, 500, "INTERNAL_ERROR")
    assert not any(str(item) in response.text for item in items)
    assert await _state(audit_db, task.id) == before


# --- 條件和發布的結果一致 ---------------------------------------------------------------

CODE_OF = {
    "annotators": "annotators_short",
    "reviewers": "reviewers_short",
    "nonArbiterReviewers": "non_arbiter_reviewers_short",
    "officialPoolAfterSampling": "official_pool_short",
    "officialPool": "official_pool_short",
    "iaaComputed": "iaa_not_computed",
    "datasetReady": "dataset_not_ready",
}


async def _unmet(browser: Browser, task_id: uuid.UUID, kind: str) -> list[str]:
    data = (await browser.request("GET", overview_path(task_id))).json()["data"]
    (option,) = [o for o in data["publications"] if o["kind"] == kind]
    unmet = [c for c in option["conditions"] if not c["met"]]
    assert option["canPublish"] is (unmet == [])
    return [
        "dataset_missing"
        if c["key"].startswith("officialPool") and c["actual"] is None
        else CODE_OF[c["key"]]
        for c in unmet
    ]


Gap = Callable[[AsyncSession, ReadyTask, ScriptedDatasetSource], Awaitable[None]]


async def _nothing(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    """Leave every condition met."""


async def _one_annotator_less(
    db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource
) -> None:
    await _disable(db, task.annotators[0])


async def _no_reviewer(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    for member in task.reviewers:
        await _disable(db, member)


async def _only_arbiter(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    await _disable(db, task.reviewers[0])


async def _closed_account(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    await close_account(db, task.reviewers[0])


async def _only_unselected(
    db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource
) -> None:
    await db.execute(
        delete(TaskReviewerRosterMember).where(TaskReviewerRosterMember.task_id == task.id)
    )
    await db.commit()


async def _small_pool(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    source.item_count = 20


async def _not_ready(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    source.block_reason = "withdrawn"


async def _no_dataset(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    source.missing = True


async def _not_computed(db: AsyncSession, task: ReadyTask, source: ScriptedDatasetSource) -> None:
    await end_round(db, task.id, iaa_status="failed")


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
@pytest.mark.parametrize(
    "gap",
    [
        _nothing,
        _one_annotator_less,
        _no_reviewer,
        _only_arbiter,
        _closed_account,
        _only_unselected,
        _small_pool,
        _not_ready,
        _no_dataset,
        _not_computed,
    ],
)
async def test_the_overview_and_the_publication_say_the_same(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    source: ScriptedDatasetSource,
    gap: Gap,
    kind: str,
) -> None:
    """Scenario: 條件和發布的結果一致."""
    task = await _waiting(audit_client, audit_db)
    await gap(audit_db, task, source)
    body = next_round(1) if kind == "dry_run" else official(1)

    unmet = await _unmet(task.leader, task.id, kind)

    if gap is _nothing:
        assert unmet == []
        await published(task, body)
    else:
        assert unmet
        assert await _refused(audit_db, task, body) == [("", code) for code in unmet]
