"""The frame of a reviewer's workspace: which unit is opened, and what is told of it (spec
review-workspace-access "開哪一個單位由平台決定", "樣本編號整張清單只用一種"; design D2, D7).
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationHistoryEvent, TaskItemSearchText
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from tests.factories.datasets import SourceFile, source_file
from tests.support.annotation_list import exclude_slot
from tests.support.annotation_workspace import save_guideline
from tests.support.history import Person, add_person, add_slot_on, membership_status, submit_slot
from tests.support.leak_scan import sent_statements
from tests.support.publications import close_account
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import FRAME, Reviewer, as_reviewer, rename
from tests.support.task_authz import assert_status
from tests.support.trial_rounds import add_trial_round, close_current_cycle

pytestmark = pytest.mark.integration

JIA, YI = range(2)
UNNAMED = {"name": None, "code": None}


async def _floor(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Floor, Reviewer]:
    how = {"reviewers": 2, "slots": 0, "kind": "dry_run", "pending": [JIA, JIA, JIA]} | how
    floor = await add_floor(client, db, **how)
    return floor, await as_reviewer(client, floor, floor.reviewers[JIA])


async def _opened(reviewer: Reviewer, *address: object) -> tuple[object, ...]:
    """Return the unit, the branch and the position an address opens."""
    current = (await reviewer.frame(*address))["current"]
    return current["unitId"], current["branch"], current["position"]


# --- 開哪一個 ---------------------------------------------------------------------------


async def test_every_kind_of_address(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """Scenario: 網址的每一種; nothing says that another unit was opened."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA, JIA, JIA, YI])
    first, second, _third, foreign = floor.prepared
    writer = floor.annotators[0].member
    await jia.owes(first)
    elsewhere = floor.ready.items[-1]
    his_second = (str(second), None, 2)

    assert await _opened(jia, await floor.item_of(foreign), writer) == (str(foreign), None, None)
    for address in (
        (),
        (elsewhere, writer),
        (uuid.uuid4(), writer),
        ("CANARY", "CANARY"),
        ("", ""),
        (None, writer),
        (await floor.item_of(foreign), uuid.uuid4()),
        (await floor.item_of(foreign), "CANARY"),
        (await floor.item_of(foreign), jia.member),
        (await floor.item_of(foreign), None),
    ):
        assert await _opened(jia, *address) == his_second, address
    frame = await jia.frame()
    assert set(frame["current"]) == {
        *("unitId", "branch", "datasetItemId", "sampleId", "annotator", "position")
    }
    assert "CANARY" not in str(frame)


async def test_an_item_without_an_annotator_opens_his_first_unit_of_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA, YI])
    slot = floor.prepared[1]
    other = await add_person(db, floor.ready.id, "annotator", "陳")
    his = await add_slot_on(db, slot, other.membership_id)
    await submit_slot(db, his)
    await give_unit(db, his, jia.member)
    item = await floor.item_of(slot)

    assert await _opened(jia, item) == (str(his), None, 2)
    current = (await jia.frame(item, other.membership_id))["current"]
    assert current["annotator"] == {
        "annotatorId": str(other.membership_id),
        "name": "陳",
        "code": None,
    }


async def test_what_was_excluded_or_belongs_to_another_run_is_as_if_not_asked_for(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor, jia = await _floor(client, db)
    first, second, third = floor.prepared
    writer = floor.annotators[0].member
    await exclude_slot(db, second)

    assert await _opened(jia, await floor.item_of(second), writer) == (str(first), None, 1)
    assert await _opened(jia, await floor.item_of(second)) == (str(first), None, 1)
    assert await _opened(jia, await floor.item_of(third), writer) == (str(third), None, 2)


async def test_the_unit_of_somebody_who_has_not_submitted_is_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 一個單位都沒有 (2), 標記員還沒送出的內容不給: a draft is not told of."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA], slots=2, annotators=1)
    untouched, drafted = floor.slots
    await submit_slot(db, drafted, status="saved")
    writer = floor.annotators[0].member
    await rename(db, writer, "李")
    told = []
    for slot in (untouched, drafted):
        item = await floor.item_of(slot)
        for annotator in (writer, None):
            frame = await jia.frame(item, annotator)
            current = frame["current"]
            assert (current["unitId"], current["branch"]) == (None, "empty")
            assert (current["position"], current["datasetItemId"]) == (None, str(item))
            named = {"annotatorId": str(writer), "name": "李", "code": None}
            assert current["annotator"] == (named if annotator else None)
            for differs in ("datasetItemId", "sampleId"):
                del current[differs]
            told.append(frame)

    assert told[0] == told[2]
    assert told[1] == told[3]


async def test_off_the_roster_an_empty_unit_says_so(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor, _ = await _floor(client, db, pending=[], slots=1)
    outside = await add_person(db, floor.ready.id, "reviewer")
    reviewer = await as_reviewer(client, floor, outside.membership_id)
    item = await floor.item_of(floor.slots[0])

    frame = await reviewer.frame(item, floor.annotators[0].member)

    assert (frame["current"]["unitId"], frame["current"]["branch"]) == (None, "off_roster")
    assert (frame["unitCount"], frame["submittedCount"]) == (0, 0)


async def test_without_any_unit_nothing_is_opened(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一個單位都沒有 (1)."""
    floor, jia = await _floor(client, account_db, pending=[YI], slots=1)

    frame = await jia.frame()

    assert frame["current"] is None
    assert (frame["unitCount"], frame["submittedCount"]) == (0, 0)
    assert frame["roundNo"] == 1
    assert [each["key"] for each in frame["outputTypes"]] == ["single_label"]
    assert await floor.given(floor.prepared[0]) == [YI]


async def test_a_stage_that_has_not_begun_has_a_frame_all_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await _floor(client, account_db)
    item = await floor.item_of(floor.prepared[0])

    frame = await jia.frame(item, floor.annotators[0].member, runType="official_run")

    assert (frame["current"], frame["roundNo"], frame["unitCount"]) == (None, None, 0)
    assert frame["guidelineId"] is None
    assert frame["guidelineGroups"] == [
        {"group": "annotator", "text": "", "files": []},
        {"group": "reviewer", "text": "", "files": []},
    ]
    assert frame["taskName"] == (await jia.frame())["taskName"]


# --- 先送出自己的 -----------------------------------------------------------------------


@pytest.mark.parametrize("own", [None, "saved"], ids=["untouched", "a draft"])
async def test_an_item_he_still_has_to_annotate_is_refused_before_anybody_is_looked_for(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI, own: str | None
) -> None:
    """自己還沒送出: whatever annotator is asked for, and nobody's name or unit is read."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA, YI], slots=1)
    writer = floor.annotators[0].member
    told = []
    for slot in (*floor.prepared, *floor.slots):
        await jia.owes(slot, own)
        item = await floor.item_of(slot)
        for annotator in (writer, uuid.uuid4(), "CANARY", None):
            with sent_statements(app.state.engine.sync_engine) as sent:
                response = await jia.ask(FRAME, datasetItemId=str(item), annotatorId=annotator)
            body = assert_status(response, 409, "REVIEW_OWN_ITEM_PENDING")
            del body["traceId"], body["timestamp"]
            told.append((body, sorted(response.headers)))
            asked = " ".join(sent[_first(sent, "SET TRANSACTION", "BEGIN") :])
            assert "FROM annotation_review_unit" not in asked
            assert "author_membership_id" not in asked
            assert "users.name" not in asked.split("task_run_item", 1)[-1]

    assert all(each == told[0] for each in told)


def _first(statements: list[str], *begins: str) -> int:
    """Return where the last snapshot begins, or the beginning."""
    found = [at for at, each in enumerate(statements) if each.startswith(begins)]
    return found[-1] if found else 0


async def test_when_every_unit_waits_for_his_own_annotation_nothing_is_opened(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """有單位但每一個都要先送出自己的; after he has submitted one, that one is opened."""
    floor, jia = await _floor(client, account_db, pending=[JIA, JIA])
    owed = [await jia.owes(slot) for slot in floor.prepared]

    for address in ({}, {"datasetItemId": str(uuid.uuid4())}):
        assert_status(await jia.ask(FRAME, **address), 409, "REVIEW_OWN_ITEM_PENDING")
    await submit_slot(account_db, owed[1])

    assert await _opened(jia) == (str(floor.prepared[1]), None, 2)


# --- 外框的其他內容 ---------------------------------------------------------------------


async def test_the_progress_counts_his_units_and_the_ones_he_reviewed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA, JIA, JIA, YI])
    await review_unit(db, floor.prepared[0], jia.member)
    await review_unit(db, floor.prepared[3], floor.reviewers[YI])
    await jia.owes(floor.prepared[1])

    frame = await jia.frame()

    assert (frame["unitCount"], frame["submittedCount"]) == (3, 1)


async def test_both_groups_of_instructions_are_those_of_the_run(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """兩組說明: a version saved later is not shown, and nothing says where a file is stored."""
    db = account_db
    floor, jia = await _floor(client, db)
    assets = [
        {"object_key": "CANARY", "filename": "a.pdf", "media_type": "application/pdf"},
        {"object_key": "CANARY", "filename": "b.html", "media_type": "text/html"},
    ]
    sized = [each | {"byte_size": 3} for each in assets]
    await save_guideline(
        db,
        floor.ready.id,
        annotator="給標記員",
        reviewer="給審核員",
        reviewer_guideline_assets=sized,
    )
    await close_current_cycle(db, floor.ready.id)
    holder = floor.annotators[0].member
    await add_trial_round(db, floor.ready.id, holders=[holder])
    before = await jia.frame()
    await save_guideline(db, floor.ready.id, annotator="後來的", reviewer="後來的")

    frame = await jia.frame()

    assert frame == before
    assert uuid.UUID(frame["guidelineId"])
    files = [
        {"index": 0, "fileName": "a.pdf", "mediaType": "application/pdf"},
        {"index": 1, "fileName": "b.html", "mediaType": "application/octet-stream"},
    ]
    assert frame["guidelineGroups"] == [
        {"group": "annotator", "text": "給標記員", "files": []},
        {"group": "reviewer", "text": "給審核員", "files": files},
    ]
    assert "CANARY" not in str(frame)


async def test_a_deleted_annotator_has_a_code_and_no_name(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA])
    gone = await add_person(db, floor.ready.id, "annotator", "某")
    slot = await add_slot_on(db, floor.prepared[0], gone.membership_id)
    await submit_slot(db, slot)
    await close_account(db, gone.membership_id, deleted=True)

    current = (await jia.frame(await floor.item_of(slot), gone.membership_id))["current"]

    assert current["annotator"] == {
        "annotatorId": str(gone.membership_id),
        "name": None,
        "code": "ABC234",
    }


async def test_a_reviewer_who_joined_again_opens_what_he_reviewed_before(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor, jia = await _floor(client, db, pending=[YI, JIA])
    await review_unit(db, floor.prepared[1], jia.member)
    await membership_status(db, Person(jia.user_id, "", jia.member, "reviewer"), "removed")
    again = await add_person(db, floor.ready.id, "reviewer", user_id=jia.user_id)
    back = Reviewer(floor, jia.browser, again.membership_id, jia.user_id)

    frame = await back.frame()

    assert (frame["current"]["unitId"], frame["unitCount"]) == (str(floor.prepared[1]), 1)
    assert frame["submittedCount"] == 1


# --- 樣本編號 ---------------------------------------------------------------------------


def _records(*, missing: bool = False) -> list[dict[str, str]]:
    rows = [{"id": f"absa-{number}", "text": f"第 {number} 則"} for number in range(1, 6)]
    if missing:
        rows[-1]["id"] = ""
    return rows


FILES: dict[str, tuple[SourceFile, ...]] = {
    "every id": (source_file(_records(), public=["id", "text"]),),
    "one without": (source_file(_records(missing=True), public=["id", "text"]),),
    "one protected": (
        source_file(_records(), public=["id", "text"]),
        source_file(
            _records(), public=["text"], other=["id"], outcome="sensitive_fields_protected"
        ),
    ),
}


@pytest.mark.parametrize("which", FILES)
async def test_the_whole_list_has_one_kind_of_number(
    client: httpx.AsyncClient, account_db: AsyncSession, which: str
) -> None:
    """Scenario: 有一筆的 id 不能用; the one without an ``id`` is not even in the round."""
    _, jia = await _floor(client, account_db, pending=[JIA, JIA], files=list(FILES[which]))

    frame = await jia.frame()

    assert frame["current"]["sampleId"] == ("absa-1" if which == "every id" else "1")
    assert ("absa" in str(frame)) is (which == "every id")


async def test_what_was_not_prepared_shows_its_place_and_the_log_says_so(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA, JIA], files=list(FILES["every id"]))
    await db.execute(delete(TaskItemSearchText))
    await db.commit()

    frame = await jia.frame(await floor.item_of(floor.prepared[1]), floor.annotators[0].member)

    assert frame["current"]["sampleId"] == "2"
    assert "searchTexts=missing" in caplog.text


async def test_reading_the_frame_writes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, jia = await _floor(client, account_db)
    await jia.frame()
    await account_db.rollback()

    for model in (AnnotationReviewDraft, AnnotationHistoryEvent):
        assert await account_db.scalar(select(func.count()).select_from(model)) == 0
