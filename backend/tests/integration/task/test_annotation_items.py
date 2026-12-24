"""One page of an annotator's own items (spec annotation-list-access; spec 04-01 §標記員視圖的清單).

The datasets go through the real import. What annotators did is written straight to the tables
until #779 can submit it.
"""

import uuid
from collections.abc import Sequence
from datetime import timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetVersion
from app.modules.task.models import AnnotationRecord, Task, TaskAnnotationAssignment
from tests.factories.datasets import SourceFile, source_file
from tests.integration.dataset_rows import DIGEST, WHEN
from tests.support.annotation_list import (
    DRAFT,
    ITEMS,
    SENT,
    TASK,
    UNTOUCHED,
    member_of,
    ok_data,
    read_as,
    resubmit,
    set_config,
    set_task,
    work_on,
)
from tests.support.bound_dataset import write_dataset
from tests.support.browser import Browser
from tests.support.public_items import store_public_text
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.search_texts import prepare_search_texts
from tests.support.task_list import Role, sign_in
from tests.support.trial_rounds import RoundRow, add_official_run, add_trial_round

pytestmark = pytest.mark.integration

CALLER = "caller@example.com"
ROW_KEYS = {
    *("datasetItemId", "sampleId", "status", "submittedAt"),
    *("summary", "lastAction", "lastActivityAt"),
}


class Mine:
    """A task in its first round, and the annotator who reads the list."""

    def __init__(self, task: ReadyTask, browser: Browser, member: uuid.UUID) -> None:
        self.task, self.browser, self.member = task, browser, member

    async def page(self, role: str = "annotator", **params: Any) -> dict[str, Any]:
        query = {"runType": "dry_run", **params}
        return ok_data(await read_as(self.browser, self.task.id, role, ITEMS, **query))

    async def labels(self, **params: Any) -> list[str]:
        return [row["sampleId"] for row in (await self.page(**params))["items"]]


async def _mine(
    client: httpx.AsyncClient,
    db: AsyncSession,
    files: Sequence[SourceFile] | None = None,
    *roles: str,
) -> Mine:
    task = await add_ready_task(client, db, status="dry_run_in_progress", files=files)
    held = [Role(task.id, "annotator")]
    if "reviewer" in roles:
        held.append(Role(task.id, "reviewer"))
    browser = await sign_in(client, db, CALLER, *held)
    return Mine(task, browser, await member_of(db, task.id, CALLER))


def _named(ids: Sequence[Any], **more: Any) -> SourceFile:
    """Return a file whose records have these public ``id`` values; ``...`` leaves it out."""
    rows = [{"text": "x", **({} if value is ... else {"id": value})} for value in ids]
    return source_file(rows, public=["id", "text"], **more)


# --- 一列裡有什麼 ---------------------------------------------------------------------


async def test_a_row_has_the_listed_fields_and_nothing_of_a_draft(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 清單的一列拿得到的."""
    mine = await _mine(client, account_db)
    run = await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 3)
    await work_on(account_db, mine.task.id, run, [SENT, DRAFT, UNTOUCHED])

    response = await read_as(
        mine.browser, mine.task.id, "annotator", ITEMS, runType="dry_run", limit=2
    )
    page = ok_data(response)
    rows = [*page["items"], *(await mine.page(offset=2))["items"]]

    assert all(set(row) == ROW_KEYS for row in rows)
    assert [row["status"] for row in rows] == ["submitted", "saved", "pending"]
    assert [row["submittedAt"] is not None for row in rows] == [True, False, False]
    assert [row["sampleId"] for row in rows] == ["1", "2", "3"]
    assert [row["datasetItemId"] for row in rows] == [str(item) for item in mine.task.items[:3]]
    paging = {key: value for key, value in page.items() if key != "items"}
    assert paging == {
        "total": 3,
        "limit": 2,
        "offset": 0,
        "hasMore": True,
        "totalPages": 2,
        "nextOffset": 2,
    }
    assert response.headers["Cache-Control"] == "private, no-store"
    assert "Accept-Language" in response.headers["Vary"]


async def test_submitting_again_keeps_the_time_of_the_first_submission(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    mine = await _mine(client, account_db)
    run = await add_trial_round(account_db, mine.task.id, holders=[mine.member])
    await work_on(account_db, mine.task.id, run, [SENT])
    before = await mine.page()

    await resubmit(account_db, run.slots[0], WHEN + timedelta(days=1))

    assert await mine.page() == before
    assert before["items"][0]["submittedAt"].startswith("2026-12-18T09:00:00")


async def test_somebody_elses_identity_in_the_request_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 請求帶別人的身分."""
    mine = await _mine(client, account_db)
    other = mine.task.annotators[0]
    await add_trial_round(account_db, mine.task.id, holders=[mine.member, other, other])

    plain = await mine.page()
    asked = await mine.page(annotatorId=str(other), annotator_id=str(other), reviewerId="x")

    assert asked == plain
    assert plain["total"] == 1


async def test_a_filter_stays_inside_the_annotators_own_part(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 篩選只在自己那一份裡; the total is the card's number without a filter."""
    mine = await _mine(client, account_db)
    other = mine.task.annotators[0]
    holders = [mine.member, other, other, other, mine.member, *[other] * 4, mine.member]
    run = await add_trial_round(account_db, mine.task.id, holders=holders)
    await work_on(account_db, mine.task.id, run, [SENT] * 9 + [DRAFT])

    submitted = await mine.page(status="submitted")
    card = ok_data(await read_as(mine.browser, mine.task.id, "annotator", TASK, runType="dry_run"))

    assert (len(submitted["items"]), submitted["total"]) == (2, 2)
    assert {row["status"] for row in submitted["items"]} == {"submitted"}
    totals = {status: (await mine.page(status=status))["total"] for status in ("saved", "pending")}
    assert totals == {"saved": 1, "pending": 0}
    assert (await mine.page())["total"] == card["itemCount"] == 3


async def test_every_kind_of_read_has_only_ones_own(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S36] Scenario: 標記員只看得到自己的."""
    mine = await _mine(client, account_db)
    await set_config(account_db, mine.task.id, field_role_map={"text": "input"})
    other = mine.task.annotators[0]
    run = await add_trial_round(
        account_db, mine.task.id, holders=[other, mine.member, other, mine.member, other]
    )
    await work_on(account_db, mine.task.id, run, [SENT] * 4)
    own = {str(item) for item in (mine.task.items[1], mine.task.items[3])}

    for asked in ({}, {"search": "text", "timeZone": "UTC"}, {"status": "submitted"}):
        page = await mine.page(**asked)
        assert ({row["datasetItemId"] for row in page["items"]}, page["total"]) == (own, 2)


async def test_only_the_latest_round_is_listed_and_searched(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S63] Scenario: 試標只顯示指定回合."""
    records = [{"text": f"{'early' if n < 10 else 'late'} {n}"} for n in range(20)]
    mine = await _mine(client, account_db, [source_file(records, public=["text"])])
    await set_config(account_db, mine.task.id, field_role_map={"text": "input"})
    await add_trial_round(account_db, mine.task.id, ended=True, holders=[mine.member] * 10)
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 10)

    page = await mine.page()
    assert [row["summary"] for row in page["items"]] == [f"late {n}" for n in range(10, 20)]
    assert page["total"] == 10
    assert (await mine.page(search="early", timeZone="UTC"))["total"] == 0
    assert (await mine.page(search="late", timeZone="UTC"))["total"] == 10


async def test_the_official_run_is_what_the_dry_run_left(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S64] Scenario: 正式標記是扣掉試標的剩餘: the caller has every item of both."""
    mine = await _mine(client, account_db)
    dry = await add_trial_round(account_db, mine.task.id, ended=True, holders=[mine.member] * 20)
    before = {row["datasetItemId"] for row in (await mine.page(limit=100))["items"]}
    await add_official_run(
        account_db, mine.task.id, round_id=dry.round_id, holders=[mine.member] * 80
    )

    page = await mine.page(runType="official_run", limit=100)

    listed = {row["datasetItemId"] for row in page["items"]}
    assert (len(before), len(listed), page["total"]) == (20, 80, 80)
    assert not before & listed


async def test_a_page_past_the_end_is_empty_and_keeps_the_total(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 形狀不對與超過最後一頁 (the page)."""
    mine = await _mine(client, account_db)
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 45)

    page = await mine.page(offset=60)

    assert (page["items"], page["total"], page["hasMore"]) == ([], 45, False)
    assert len((await mine.page(offset=40))["items"]) == 5


async def test_a_reviewer_and_a_stage_not_started_have_an_empty_page(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 兼任標記員與審核員時各讀各的 (the list); 還沒開始的標記階段 (the list)."""
    mine = await _mine(client, account_db, None, "reviewer")
    run = await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 2)
    await work_on(account_db, mine.task.id, run, [SENT])

    empty = {
        "items": [],
        "total": 0,
        "limit": 20,
        "offset": 0,
        "hasMore": False,
        "totalPages": 0,
        "nextOffset": None,
    }
    assert await mine.page("reviewer") == empty
    assert await mine.page("reviewer", status="submitted") == empty
    assert await mine.page(runType="official_run") == empty
    assert (await mine.page())["total"] == 2


async def test_after_a_hand_over_each_sees_their_own(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 重新指派之後: the successor does not learn that there was a draft."""
    mine = await _mine(client, account_db)
    task_id = mine.task.id
    next_one = await sign_in(client, account_db, "next@example.com", Role(task_id, "annotator"))
    successor = await member_of(account_db, task_id, "next@example.com")
    run = await add_trial_round(account_db, task_id, holders=[mine.member] * 2)
    await work_on(account_db, task_id, run, [DRAFT])
    await _hand_over(account_db, run, successor)

    assert await mine.labels() == ["2"]
    [row] = (await Mine(mine.task, next_one, successor).page())["items"]
    assert (row["sampleId"], row["status"], row["submittedAt"]) == ("1", "pending", None)


async def _hand_over(db: AsyncSession, run: RoundRow, successor: uuid.UUID) -> None:
    """Give the first slot to somebody else, as #1258 will: the draft is abandoned."""
    slot = run.slots[0]
    await db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.assignment_id == slot)
        .values(status="abandoned", abandoned_at=WHEN)
    )
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot)
        .values(assignee_membership_id=successor)
    )
    await db.commit()


# --- ID 欄 --------------------------------------------------------------------------


async def test_the_position_is_the_one_of_the_whole_stage(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 位置是整個階段的位置."""
    mine = await _mine(client, account_db)
    task_id, other = mine.task.id, mine.task.annotators[0]
    holders: list[uuid.UUID] = [other] * 10
    for position in (3, 7, 9):
        holders[position - 1] = mine.member
    run = await add_trial_round(account_db, task_id, holders=holders)
    await work_on(account_db, task_id, run, [*[UNTOUCHED] * 6, SENT])

    assert await mine.labels() == ["3", "7", "9"]
    assert await mine.labels(status="submitted") == ["7"]
    assert await mine.labels(offset=1, limit=1) == ["7"]


async def test_every_row_shows_the_public_id(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一筆都有可公開的 id: two files, numbers in the spelling of the file."""
    second = source_file(
        b'[{"id": 1.10, "text": "x"}, {"id": 0, "text": "x"}, {"id": true, "text": "x"}]',
        public=["id", "text"],
    )
    mine = await _mine(client, account_db, [_named(["ASP-012", "ASP-047"]), second])
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 5)

    assert await mine.labels() == ["ASP-012", "ASP-047", "1.10", "0", "true"]


CANARY_IDS = ["CANARY-ID-1", "CANARY-ID-2"]


@pytest.mark.parametrize(
    ("files", "roles"),
    [
        pytest.param(
            [
                _named(CANARY_IDS),
                source_file([{"id": "CANARY-ID", "text": "x"}], public=["text"], answer=["id"]),
            ],
            {},
            id="protected-in-one-file",
        ),
        pytest.param([_named([*CANARY_IDS, "CANARY-ID-3"])], {"id": "output"}, id="an-output"),
        pytest.param([_named([*CANARY_IDS, ...])], {}, id="one-is-missing"),
        pytest.param([_named([*CANARY_IDS, ""])], {}, id="one-is-empty"),
    ],
)
async def test_one_unusable_id_makes_every_row_a_position(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    caplog: pytest.LogCaptureFixture,
    files: list[SourceFile],
    roles: dict[str, str],
) -> None:
    """Scenario: 四種不能用 id 的資料集."""
    mine = await _mine(client, account_db, files)
    await set_config(account_db, mine.task.id, field_role_map={"text": "input", **roles})
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 3)

    page = await mine.page()

    assert [row["sampleId"] for row in page["items"]] == ["1", "2", "3"]
    assert "CANARY" not in repr(page) + caplog.text


async def test_a_long_id_is_cut_between_characters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 編號的長度."""
    exact = "x" * 199 + "\U0001f600"
    mine = await _mine(client, account_db, [_named([exact, exact + "y"])])
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 2)

    assert await mine.labels() == [exact, exact + "…"]


async def test_an_integer_no_program_would_decode_is_cut_too(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    mine = await _mine(client, account_db)
    creator = (await account_db.get_one(Task, mine.task.id)).created_by_user_id
    draft = await write_dataset(account_db, creator, files=[_named([1, 2])], sealed=False)
    await store_public_text(account_db, draft.items[0], '{"id": ' + "9" * 5000 + "}")
    await account_db.execute(
        update(DatasetVersion)
        .where(DatasetVersion.id == draft.version_id)
        .values(state="sealed", content_digest=DIGEST, sealed_at=WHEN)
    )
    await set_task(account_db, mine.task.id, dataset_version_id=draft.version_id)
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 2)
    await prepare_search_texts(account_db, mine.task.id)

    assert await mine.labels() == ["9" * 200 + "…", "2"]


async def test_awkward_protected_names_do_not_break_the_list(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """PostgreSQL refuses to decode such a name, and says it, as soon as it has to."""
    protected = ["CANARY-\x00-name", "CANARY-\ud800-name", 'CANARY "name"\\u0041']
    rows = [{"id": f"r{row}", **dict.fromkeys(protected, "CANARY-value")} for row in (1, 2)]
    file = source_file(rows, public=["id"], answer=protected[:1], other=protected[1:])
    mine = await _mine(client, account_db, [file])
    await add_trial_round(account_db, mine.task.id, holders=[mine.member] * 2)

    page = await mine.page()

    assert [row["sampleId"] for row in page["items"]] == ["r1", "r2"]
    assert "CANARY" not in repr(page) + caplog.text
