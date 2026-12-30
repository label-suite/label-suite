"""Which rows a reviewer's list has, and what they say beside the answers (spec 04-01).

Covers "一列是一個審核單位" and "清單只列我的單位，和工作區左欄相同" of the spec review-unit-list.
"""

from datetime import datetime
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_work import WHEN
from tests.support.review_floor import Floor, add_floor
from tests.support.review_list import (
    another,
    leave_the_roster,
    listed,
    make_arbiter,
    units_of,
    whole_list,
)
from tests.support.review_sending import really_review
from tests.support.review_units import give_unit
from tests.support.review_workspace import Reviewer, as_reviewer, rename
from tests.support.ruling import really_rule

pytestmark = pytest.mark.integration

JIA, YI = range(2)
ROW = {
    "unitId",
    "datasetItemId",
    "sampleId",
    "summary",
    "annotator",
    "state",
    "action",
    "submittedAt",
    "lastAction",
    "lastActivityAt",
    "review",
}


async def _floor(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Floor, Reviewer]:
    how = {"reviewers": 2, "slots": 0, "kind": "dry_run", "pending": [JIA, JIA, JIA]} | how
    floor = await add_floor(client, db, **how)
    return floor, await as_reviewer(client, floor, floor.reviewers[JIA])


async def test_every_annotator_who_submitted_an_item_is_a_row_beside_the_others(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S116] 審核員清單一列是一個審核單位."""
    floor, jia = await _floor(client, account_db)
    first, second, third = floor.prepared
    await rename(account_db, floor.annotators[0].member, "王小明")
    more = [(await another(floor, second, name, jia.member))[0] for name in ("李雅婷", "陳怡")]

    page = await listed(jia)

    rows = page["items"]
    assert units_of(rows) == [first, second, *more, third]
    assert (page["total"], page["unitCount"]) == (5, 5)
    item = str(await floor.item_of(second))
    assert [row["datasetItemId"] == item for row in rows] == [False, True, True, True, False]
    assert len({(row["sampleId"], row["summary"]) for row in rows[1:4]}) == 1
    assert [row["annotator"]["name"] for row in rows] == [
        "王小明",
        "王小明",
        "李雅婷",
        "陳怡",
        "王小明",
    ]
    assert {row["annotator"]["code"] for row in rows} == {None}
    assert rows[0]["annotator"]["annotatorId"] == str(floor.annotators[0].member)
    assert all(set(row) == ROW for row in rows)
    assert datetime.fromisoformat(rows[0]["submittedAt"]) == WHEN


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_both_stages_have_the_same_list(
    client: httpx.AsyncClient, account_db: AsyncSession, kind: str
) -> None:
    """[04-01-S117] 兩種標記階段共用同一份清單."""
    floor, jia = await _floor(client, account_db, kind=kind)

    rows = (await listed(jia))["items"]
    other = "official_run" if kind == "dry_run" else "dry_run"
    elsewhere = await listed(jia, runType=other)

    assert units_of(rows) == list(floor.prepared)
    assert all(set(row) == ROW for row in rows)
    assert (elsewhere["items"], elsewhere["total"], elsewhere["unitCount"]) == ([], 0, 0)


async def test_a_draft_is_no_unit_and_nobody_is_told_of_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S179] 只存草稿不構成審核單位."""
    floor, jia = await _floor(client, account_db, pending=[JIA])
    [submitted] = floor.prepared
    before = await listed(jia)
    draft, who = await another(floor, submitted, "CANARY-NAME", None, status="saved")

    after = await listed(jia)

    assert units_of(after["items"]) == [submitted]
    assert after == before
    assert not [each for each in ("CANARY", str(draft), str(who)) if each in str(after)]


async def test_only_what_is_mine_is_listed_and_counted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S174] 清單只列自己的單位: 4 of 15."""
    places = [JIA, YI, None, YI, JIA, *[YI] * 4, JIA, None, *[YI] * 3, JIA]
    floor, jia = await _floor(client, account_db, pending=places)
    await really_review(floor, floor.prepared[1], floor.reviewers[YI])
    await really_review(floor, floor.prepared[3], floor.reviewers[YI], settled=True)

    page = await listed(jia)

    mine = [unit for unit, place in zip(floor.prepared, places, strict=True) if place == JIA]
    assert units_of(page["items"]) == mine
    assert (page["total"], page["unitCount"]) == (4, 4)


async def test_the_kinds_of_units_that_are_his(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S233] 清單列出四種我的單位: his, one he reviewed under a membership he has no more,
    one he can rule on and one he ruled on; the left column has the same."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0, 1, 0, 0, 1, 0], slots=0, kind="dry_run"
    )
    other, own = floor.reviewers
    disputed, assigned, settled_elsewhere, pending_elsewhere, before, ruled = floor.prepared
    await really_review(floor, before, own, settled=True)
    account = await floor.user_of(own)
    await floor.remove(own)
    own = await floor.join(account)
    await make_arbiter(floor, own)
    await really_review(floor, disputed, other)
    await really_review(floor, assigned, own, settled=True)
    await really_review(floor, settled_elsewhere, other, settled=True)
    await really_review(floor, ruled, other)
    who = await as_reviewer(client, floor, own)
    await really_rule(who, ruled)

    page = await listed(who)

    assert [(row["unitId"], row["state"], row["action"]) for row in page["items"]] == [
        (str(disputed), "disputed", "arbitrate"),
        (str(assigned), "finalized", "edit"),
        (str(before), "finalized", "edit"),
        (str(ruled), "finalized", "edit"),
    ]
    assert (page["total"], page["unitCount"]) == (4, 4)
    assert units_of((await who.column())["items"]) == units_of(page["items"])
    assert str(pending_elsewhere) not in str(page)
    # Whose the disputed one is, is nobody's business.
    assert str(other) not in str(page)


async def test_what_he_ruled_on_stays_on_his_list(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 裁定過的單位一直留在清單: settled, still waiting, and after he left the roster."""
    floor = await add_floor(
        client, account_db, reviewers=1, arbiters=1, pending=[0, 0, 0], slots=0, kind="dry_run"
    )
    other, own = floor.reviewers
    settled, waiting, last = floor.prepared
    for slot in floor.prepared:
        await really_review(floor, slot, other)
    who = await as_reviewer(client, floor, own)
    for slot, choice in ((settled, "reviewer"), (waiting, "neither"), (last, "annotator")):
        await really_rule(who, slot, choice)
    before = units_of((await listed(who))["items"])
    await leave_the_roster(floor, own)

    after, column = await listed(who), await who.column()

    assert before == units_of(after["items"]) == units_of(column["items"]) == list(floor.prepared)
    assert (await who.unit(waiting))["branch"] == "ruled"
    assert [(row["state"], row["action"]) for row in after["items"]] == [
        ("finalized", "edit"),
        ("disputed", "edit"),
        ("finalized", "edit"),
    ]


async def test_the_list_and_the_left_column_have_the_same_units(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S175] 兩頁的單位集合一致, page by page."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[1, 0, 0, 1, 1, 0], slots=0, kind="dry_run"
    )
    other, own = floor.reviewers
    await really_review(floor, floor.prepared[1], other)
    await really_review(floor, floor.prepared[3], own)
    user = await floor.user_of(own)
    await floor.remove(own)
    again = await floor.join(user)
    await give_unit(db, floor.prepared[4], again)
    who = await as_reviewer(client, floor, again)

    rows = await whole_list(who, limit=2)
    column: list[dict[str, Any]] = []
    for offset in range(0, len(rows) + 2, 2):
        page = await who.column(limit=2, offset=offset)
        column += page["items"]
        assert page["total"] == len(rows)

    assert units_of(rows) == units_of(column)
    assert units_of(rows) == [floor.prepared[3], floor.prepared[4]]
    assert [row["state"] for row in rows] == [row["state"] for row in column]
    assert [row["annotator"] for row in rows] == [row["annotator"] for row in column]
    assert [row["sampleId"] for row in rows] == [row["sample"]["sampleId"] for row in column]


async def test_a_dispute_he_may_arbitrate_is_not_left_out(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S176] 具資格的爭議單位不被過濾."""
    floor = await add_floor(
        client, account_db, reviewers=1, arbiters=1, pending=[0, 0], slots=0, kind="dry_run"
    )
    other, arbiter = floor.reviewers
    await really_review(floor, floor.prepared[1], other)

    page = await listed(await as_reviewer(client, floor, arbiter))

    [row] = page["items"]
    assert (row["unitId"], row["action"]) == (str(floor.prepared[1]), "arbitrate")
    assert page["unitCount"] == 1


@pytest.mark.parametrize("how", ["off the roster", "joined again"])
async def test_what_he_reviewed_stays_on_his_list(
    client: httpx.AsyncClient, account_db: AsyncSession, how: str
) -> None:
    """[04-01-S177] 離冊後仍看得到自己審過的單位."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=2, pending=[JIA, JIA, YI], slots=0, kind="dry_run"
    )
    member = floor.reviewers[JIA]
    await really_review(floor, floor.prepared[0], member)
    await really_review(floor, floor.prepared[1], member, settled=True)
    if how == "off the roster":
        await leave_the_roster(floor, member)
    else:
        user = await floor.user_of(member)
        await floor.remove(member)
        member = await floor.join(user)

    page = await listed(await as_reviewer(client, floor, member))

    assert [(row["unitId"], row["state"], row["action"]) for row in page["items"]] == [
        (str(floor.prepared[0]), "disputed", "edit"),
        (str(floor.prepared[1]), "finalized", "edit"),
    ]
    assert page["total"] == 2


async def test_an_arbiter_is_given_nothing_new_to_review(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-01-S182] 仲裁者不接收新審核單位; what was his before still is."""
    floor = await add_floor(
        client, account_db, reviewers=1, arbiters=1, pending=[1], slots=2, kind="dry_run"
    )
    other, arbiter = floor.reviewers
    who = await as_reviewer(client, floor, arbiter)
    await floor.submit(0, 1)

    assert units_of((await listed(who))["items"]) == [floor.prepared[0]]
    theirs = await listed(await as_reviewer(client, floor, other))
    assert units_of(theirs["items"]) == list(floor.slots)


async def test_whoever_joined_again_has_what_he_reviewed_before(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S469] 重新加入的審核員左欄還有以前審過的, and the list has the same."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=2, pending=[JIA, JIA, YI, YI], slots=0, kind="dry_run"
    )
    first, second, third, _ = floor.prepared
    before = floor.reviewers[JIA]
    await really_review(floor, first, before)
    await really_review(floor, second, before, settled=True)
    user = await floor.user_of(before)
    await floor.remove(before)
    again = await floor.join(user)
    await give_unit(db, third, again)
    who = await as_reviewer(client, floor, again)

    page, column, frame = await listed(who), await who.column(), await who.frame()

    assert units_of(page["items"]) == units_of(column["items"]) == [first, second, third]
    assert page["unitCount"] == frame["unitCount"] == 3


async def test_a_state_leaves_only_its_rows(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """選一個狀態只剩那幾列: the number of all his units does not change."""
    db = account_db
    floor, jia = await _floor(client, db, pending=[JIA] * 6)
    units = floor.prepared
    none = await listed(jia, state="disputed")
    for unit in (units[1], units[4]):
        await really_review(floor, unit, jia.member)
    await really_review(floor, units[2], jia.member, settled=True)

    whole = await listed(jia)
    pages = {state: await listed(jia, state=state) for state in ("pending", "disputed")}
    settled = await whole_list(jia, state="finalized", limit=1)
    split = await whole_list(jia, state="pending", limit=2)

    assert units_of(pages["pending"]["items"]) == [units[0], units[3], units[5]]
    assert pages["pending"]["items"] == [whole["items"][n] for n in (0, 3, 5)] == split
    assert units_of(pages["disputed"]["items"]) == [units[1], units[4]]
    assert (pages["disputed"]["total"], pages["disputed"]["unitCount"]) == (2, 6)
    assert units_of(settled) == [units[2]]
    assert (none["items"], none["total"], none["unitCount"]) == ([], 0, 6)


async def test_a_reviewer_without_a_unit_has_none_whatever_he_asks_for(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """審核員沒有任何單位: only then is the number of units 0."""
    _, jia = await _floor(client, account_db, pending=[YI, None])

    for how in ({}, {"state": "pending"}, {"offset": 20}):
        page = await listed(jia, **how)
        assert (page["items"], page["total"], page["unitCount"]) == ([], 0, 0)


async def test_past_the_end_the_page_is_empty_and_counts_all_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _, jia = await _floor(client, account_db)

    past = await listed(jia, offset=3)

    assert (past["items"], past["total"], past["unitCount"]) == ([], 3, 3)
    assert past["hasMore"] is False
