"""The left column of a reviewer's workspace: whose units, their groups and what is told of them.

Covers "停用的列只有該有的" and "四種標記員" of the spec review-workspace-access, and "只列他的單位"
and "一組被切在兩頁" of review-workspace.
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.datasets import source_file
from tests.support.annotation_list import set_config
from tests.support.history import add_person, add_slot_on, submit_slot
from tests.support.leak_scan import sent_statements
from tests.support.publications import close_account
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit, review_unit
from tests.support.review_workspace import Reviewer, as_reviewer, rename
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

JIA, YI = range(2)
ROW = {"unitId", "position", "annotator", "state", "blocked", "sample"}
SAMPLE = {"datasetItemId", "sampleId", "unitCount", "summary", "turnCount", "speakerCount"}
ANNOTATOR = {"annotatorId", "name", "code"}


async def _floor(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Floor, Reviewer]:
    how = {"reviewers": 2, "slots": 0, "kind": "dry_run", "pending": [JIA, JIA, JIA]} | how
    floor = await add_floor(client, db, **how)
    return floor, await as_reviewer(client, floor, floor.reviewers[JIA])


async def _another(
    db: AsyncSession, floor: Floor, slot: uuid.UUID, name: str, reviewer: uuid.UUID
) -> tuple[uuid.UUID, uuid.UUID]:
    """Let somebody else submit the item of ``slot`` too; return the unit and his membership."""
    person = await add_person(db, floor.ready.id, "annotator", name)
    unit = await add_slot_on(db, slot, person.membership_id)
    await submit_slot(db, unit)
    await give_unit(db, unit, reviewer)
    return unit, person.membership_id


async def test_the_units_of_an_item_stand_together_across_pages(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 一組被切在兩頁: the number of a group does not depend on the page."""
    db = account_db
    floor, jia = await _floor(client, db)
    first, second, third = floor.prepared
    more = [(await _another(db, floor, second, name, jia.member))[0] for name in ("甲", "乙")]
    await _another(db, floor, second, "丙", floor.reviewers[YI])

    whole = await jia.column()
    pages = [await jia.column(limit=2, offset=offset) for offset in (0, 2, 4)]

    rows = whole["items"]
    assert [row["unitId"] for row in rows] == [str(each) for each in (first, second, *more, third)]
    assert [row["position"] for row in rows] == [1, 2, 3, 4, 5]
    assert [row["sample"]["unitCount"] for row in rows] == [1, 3, 3, 3, 1]
    assert len({str(row["sample"]) for row in rows}) == 3
    assert [row for page in pages for row in page["items"]] == rows
    assert {page["total"] for page in (whole, *pages)} == {5}
    assert (pages[0]["nextOffset"], pages[2]["nextOffset"]) == (2, None)


async def test_past_the_end_and_before_the_stage_the_page_is_empty(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, jia = await _floor(client, account_db)

    past = await jia.column(offset=3)
    before = await jia.column(runType="official_run")

    assert (past["items"], past["total"], past["hasMore"]) == ([], 3, False)
    assert (before["items"], before["total"]) == ([], 0)


async def test_all_three_kinds_of_units_are_in_it_and_the_frame_says_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只列他的單位: assigned, reviewed and open to arbitration."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0, 1, 0, 1, None], slots=0, kind="dry_run"
    )
    one, arbiter = floor.reviewers
    pending, own, disputed, settled, _nobodys = floor.prepared
    await review_unit(db, disputed, one)
    await review_unit(db, settled, arbiter, settled=True)
    who = await as_reviewer(client, floor, arbiter)

    column, frame = await who.column(), await who.frame()

    rows = [(row["unitId"], row["state"], row["position"]) for row in column["items"]]
    assert rows == [
        (str(own), "pending", 1),
        (str(disputed), "disputed", 2),
        (str(settled), "finalized", 3),
    ]
    assert column["total"] == frame["unitCount"] == 3
    assert frame["submittedCount"] == 1
    assert str(pending) not in str(column)
    # Whose the disputed one is, is nobody's business.
    assert str(one) not in str(column)


async def test_a_row_that_waits_for_his_own_annotation_has_these_keys_and_no_other(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 停用的列只有該有的, whatever the state of the unit is."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA, JIA, JIA, JIA])
    pending, disputed, settled, free = floor.prepared
    await rename(db, floor.annotators[0].member, "王小明")
    await review_unit(db, disputed, jia.member)
    await review_unit(db, settled, jia.member, settled=True)
    before = await jia.column()
    for slot, status in ((pending, None), (disputed, "saved"), (settled, None)):
        await jia.owes(slot, status)

    column = await jia.column()

    rows = column["items"]
    assert [row["blocked"] for row in rows] == [True, True, True, False]
    assert [row["state"] for row in rows] == ["pending", "disputed", "finalized", "pending"]
    for row in rows:
        assert set(row) == ROW
        assert set(row["sample"]) == SAMPLE
        assert set(row["annotator"]) == ANNOTATOR
        assert (row["annotator"]["name"], row["sample"]["unitCount"]) == ("王小明", 1)
    # Nothing but the mark tells the two apart, and the counts stay.
    for row in rows:
        row["blocked"] = False
    assert column == before
    frame = await jia.frame(await floor.item_of(free), floor.annotators[0].member)
    assert (frame["unitCount"], frame["submittedCount"]) == (4, 2)


async def test_what_the_annotators_are_called(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 四種標記員: one of two of a name is in the column, and both have codes."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA])
    [slot] = floor.prepared
    wang, li = floor.annotators[0].member, "李小華"
    await rename(db, wang, "王小明")
    _, other = await _another(db, floor, slot, "王小明", floor.reviewers[YI])
    _, alone = await _another(db, floor, slot, li, jia.member)
    _, gone = await _another(db, floor, slot, "被刪除的人", jia.member)
    await close_account(db, gone, deleted=True)

    response = await jia.ask("listReviewWorkspaceUnits")
    rows = response.json()["data"]["items"]
    named = {row["annotator"]["annotatorId"]: row["annotator"] for row in rows}

    assert set(named) == {str(wang), str(alone), str(gone)}
    code = named[str(wang)]["code"]
    assert (named[str(wang)]["name"], len(code)) == ("王小明", 6)
    assert named[str(alone)] == {"annotatorId": str(alone), "name": li, "code": None}
    assert (named[str(gone)]["name"], named[str(gone)]["code"]) == (None, "ABC234")
    # The frame calls them the same.
    item = await floor.item_of(slot)
    assert (await jia.frame(item, wang))["current"]["annotator"] == named[str(wang)]
    theirs = (await jia.frame(item, other))["current"]["annotator"]
    assert theirs["code"] not in (None, code)
    accounts = [str(await floor.user_of(member)) for member in (wang, other, alone, gone)]
    assert not [each for each in ("@", *accounts) if each in response.text]


TALK = [
    {"said": "你好", "who": "甲"},
    {"said": "再見", "who": "乙"},
    {"said": "好", "who": "甲"},
]


async def test_a_dialogue_says_how_many_turns_and_people_there_are(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """對話串的則數與人數, in the language that is asked for."""
    db = account_db
    file = source_file(
        [{"id": "t-1", "text": TALK}, {"id": "t-2", "text": []}], public=["id", "text"]
    )
    floor = await add_floor(
        client, db, reviewers=1, pending=[], slots=0, kind="dry_run", files=[file]
    )
    thread = {"column": "text", "text": "said", "speaker": "who", "turn_id": None, "reply_to": None}
    await set_config(db, floor.ready.id, thread_field_map=thread)
    holder = floor.annotators[0].member
    run = await add_trial_round(db, floor.ready.id, holders=[holder, holder])
    for slot in run.slots:
        await submit_slot(db, slot)
        await give_unit(db, slot, floor.reviewers[JIA])
    jia = await as_reviewer(client, floor, floor.reviewers[JIA])

    talk, empty = [
        (row["sample"]["sampleId"], *(row["sample"][name] for name in COUNTED))
        for row in (await jia.column(locale="zh-TW"))["items"]
    ]

    assert talk == ("t-1", "甲：你好", 3, 2)
    assert empty == ("t-2", None, None, None)


COUNTED = ("summary", "turnCount", "speakerCount")


async def test_the_summary_never_shows_an_id_and_the_language_is_told(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    file = source_file(
        [{"id": f"absa-{number}", "text": "咖啡很好"} for number in (1, 2)], public=["id", "text"]
    )
    floor, jia = await _floor(client, db, pending=[JIA], files=[file])
    await set_config(db, floor.ready.id, list_title="id")

    response = await jia.ask("listReviewWorkspaceUnits")

    [row] = response.json()["data"]["items"]
    assert (row["sample"]["sampleId"], row["sample"]["summary"]) == ("absa-1", None)
    assert "Accept-Language" in response.headers["Vary"]
    assert response.headers["Cache-Control"] == "private, no-store"


async def test_the_number_of_statements_does_not_grow_with_the_units(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """查詢次數固定, for one unit and for a page of them."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA] * 12)
    for name in ("甲", "乙"):
        await _another(db, floor, floor.prepared[0], name, jia.member)
    engine, counted = app.state.engine.sync_engine, []

    for limit in (1, 14):
        with sent_statements(engine) as sent:
            assert len((await jia.column(limit=limit))["items"]) == limit
        counted.append(len(sent))

    assert counted[0] == counted[1]
