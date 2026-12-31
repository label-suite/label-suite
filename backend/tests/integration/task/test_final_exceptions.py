"""The list of the exception pool in the task's detail.

Spec leader-rulings "例外池的表和數字是同一份".

An arbiter's rulings are sent for real. Those of a project leader are written the way
``leave_ruled`` does; that he really leaves an item is in ``test_leader_ruling.py``.
"""

import json
from datetime import datetime
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.repository import TaskMembershipRepository
from app.modules.task.work_states import RuledAs
from tests.support.annotation_list import exclude_slot, ok_data
from tests.support.arbitration import RULED_AT, leave_ruled, ruled
from tests.support.datasets import statements
from tests.support.exceptions import FRAME, leave_open
from tests.support.history import submit_slot
from tests.support.leader_rulings import POOL, Ruler, ruler_of
from tests.support.publications import overview_path
from tests.support.review_sending import ONE, TEXT, THREE, TWO
from tests.support.review_workspace import rename
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status
from tests.support.task_members import overview

pytestmark = pytest.mark.integration

BYPASS = {"decision": "bypass", "reason": "CANARY-reviewer"}


async def _in_dispute(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> Court:
    where = await court(client, db, **how)
    for unit in where.floor.slots:
        await where.jia.sent(unit, dict.fromkeys(how.get("outputs", (ONE,)), BYPASS))
    return where


async def _numbers(ruler: Ruler) -> tuple[int, ...]:
    """Return how many are left, as the pool, the workspace, the members and the overview say."""
    task_id = ruler.floor.ready.id
    data = ok_data(await ruler.browser.request("GET", overview_path(task_id)))
    shown = {each["key"]: each["actual"] for each in data["progress"]["conditions"]}
    return (
        (await ruler.pool(limit=1))["total"],
        (await ruler.leader.frame())["pendingCount"],
        (await overview(ruler.browser, task_id))["reviewAssignments"]["exceptionsPending"],
        shown["exceptionsResolved"],
    )


async def test_a_row_says_who_and_why_and_has_no_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The rows of the workspace, in their order; a reason may be empty."""
    db = account_db
    where = await court(client, db, outputs=THREE, slots=2)
    floor, (first, second) = where.floor, where.floor.slots
    for unit in floor.slots:
        await where.jia.sent(unit, dict.fromkeys(THREE, BYPASS))
    await leave_open(where, first, 0, 2)
    kinds = [ruled(kind, choice="neither") for kind in THREE]
    await where.settle(second, *kinds)
    for member, name in (
        (floor.annotators[0].member, "王小明"),
        (where.jia.who.member, "陳怡"),
        (where.arbiter.member, "李雅婷"),
    ):
        await rename(db, member, name)
    ruler = ruler_of(floor)

    page = await ruler.pool()

    listed = await ruler.leader.rows()
    rows = page["items"]
    assert [each["exceptionId"] for each in rows] == [each["exceptionId"] for each in listed]
    assert [each["sampleId"] for each in rows] == [each["sampleId"] for each in listed]
    assert [each["outputType"] for each in rows] == [ONE, TEXT, *THREE]
    assert [each["reason"] for each in rows] == ["neither fits"] * 2 + [""] * 3
    assert page["total"] == 5
    named = [[each[part]["name"] for part in ("annotator", "reviewer", "arbiter")] for each in rows]
    assert named == [["王小明", "陳怡", "李雅婷"]] * 5
    assert {each["ruledAs"] for each in rows} == {"arbiter"}
    assert not any(each["isBlocked"] for each in rows)
    assert rows[0]["enteredAt"] == rows[1]["enteredAt"] < rows[2]["enteredAt"]
    told = json.dumps(page)
    assert not any(word in told for word in ("@", "CANARY", "itemKey", "paths", "made up"))


@pytest.mark.parametrize("ruled_as", ["leader_no_arbiter", "leader_arbiters_involved"])
async def test_a_leader_who_ruled_is_not_named(
    client: httpx.AsyncClient, account_db: AsyncSession, ruled_as: RuledAs
) -> None:
    """The source says why it was he; opened, the item says the same and his name."""
    where = await _in_dispute(client, account_db)
    [unit] = where.floor.slots
    ruler = ruler_of(where.floor)
    members = TaskMembershipRepository(account_db)
    himself = await members.active_id(
        where.floor.ready.id, await ruler_of(where.floor).leader.user_id(), "project_leader"
    )
    assert himself is not None
    await leave_ruled(account_db, unit, himself, ruled_as=ruled_as, reason="his reason")

    [row] = (await ruler.pool())["items"]

    assert (row["ruledAs"], row["arbiter"], row["reason"]) == (ruled_as, None, "his reason")
    assert datetime.fromisoformat(row["enteredAt"]) == RULED_AT
    ruler_told = (await ruler.leader.item(row["exceptionId"]))["ruler"]
    assert (ruler_told["role"], ruler_told["ruledAs"]) == ("project_leader", ruled_as)
    assert ruler_told["name"]


async def test_two_of_one_name_have_a_code(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same names and codes as in the item when it is opened."""
    where = await _in_dispute(client, account_db)
    [unit] = where.floor.slots
    await leave_open(where, unit, 0)
    for member in (where.floor.annotators[0].member, where.arbiter.member):
        await rename(account_db, member, "王小明")
    await rename(account_db, where.jia.who.member, "陳怡")
    ruler = ruler_of(where.floor)

    [row] = (await ruler.pool())["items"]

    told = await ruler.leader.item(row["exceptionId"])
    for part, there in (("annotator", "annotator"), ("reviewer", "reviewer"), ("arbiter", "ruler")):
        names = ("name", "shortCode", "deletedCode")
        assert [row[part][each] for each in names] == [told[there][each] for each in names]
    assert row["annotator"]["shortCode"] != row["arbiter"]["shortCode"]
    assert row["reviewer"]["shortCode"] is None


async def test_of_his_own_item_the_reason_is_not_told(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己還沒送出的只剩輪廓, the pool: the row and the number stay."""
    where = await _in_dispute(client, account_db, slots=2)
    first, second = where.floor.slots
    for unit in (first, second):
        await leave_open(where, unit, 0)
    ruler = ruler_of(where.floor)
    whole = (await ruler.pool())["items"]
    owed = await ruler.leader.owes(second)

    page = await ruler.pool()

    assert page["total"] == 2
    assert page["items"] == [whole[0], whole[1] | {"isBlocked": True, "reason": None}]
    await submit_slot(account_db, owed)
    assert (await ruler.pool())["items"] == whole


async def test_the_stages_are_not_added_up_and_every_number_is_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S291] Scenario: 例外池兩階段不相加: one of the dry run and none of the official run.

    The number is that of the workspace, the members and the overview, where the dry run's is a
    condition of ending the round and the official run's one of closing the task.
    """
    # Another unit keeps the round going.
    where = await court(client, account_db, slots=2)
    unit, _ = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    ruler = ruler_of(where.floor)
    assert await _numbers(ruler) == (0, 0, 0, 0)
    await leave_open(where, unit, 0)

    assert await _numbers(ruler) == (1, 1, 1, 1)
    # The official run has not begun, so it has no pool and certainly not the dry run's.
    for response in (
        await ruler.ask(POOL, runType="official_run"),
        await ruler.leader.ask(FRAME, runType="official_run"),
    ):
        assert_status(response, 404, "NOT_FOUND")

    await ruler.leader.decide(unit, 1)
    assert await _numbers(ruler) == (0, 0, 0, 0)
    assert (await ruler.pool())["items"] == []


async def test_the_official_run_counts_its_own(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S291] (the other stage) The ended dry run has a pool of its own, which is empty."""
    where = await _in_dispute(client, account_db, kind="official_run")
    [unit] = where.floor.slots
    ruler = ruler_of(where.floor)
    await leave_open(where, unit, 0)

    assert (await ruler.pool())["total"] == 1
    assert (await ruler.pool(runType="dry_run"))["total"] == 0


async def test_an_excluded_unit_is_gone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where = await _in_dispute(client, account_db, slots=2)
    first, second = where.floor.slots
    for unit in (first, second):
        await leave_open(where, unit, 0)
    ruler = ruler_of(where.floor)
    whole = (await ruler.pool())["items"]

    await exclude_slot(account_db, first)

    page = await ruler.pool()
    assert (page["total"], page["items"]) == (1, whole[1:])


async def test_a_page_does_not_ask_more_for_more(
    client: httpx.AsyncClient, account_db: AsyncSession, db_engine: AsyncEngine
) -> None:
    """Three people, reasons and names are read once for a page, and no answer at all."""
    where = await _in_dispute(client, account_db, outputs=(ONE, TWO), slots=3)
    for unit in where.floor.slots:
        await leave_open(where, unit, 0, 1)
    ruler = ruler_of(where.floor)
    asked = []
    for limit in (1, 6):
        with statements(db_engine) as sent:
            page = await ruler.pool(limit=limit)
        assert (len(page["items"]), page["total"]) == (limit, 6)
        assert not [each for each in sent if "_payload" in each]
        asked.append(len(sent))
    assert asked[0] == asked[1]
    pages = [(await ruler.pool(limit=4, offset=at))["items"] for at in (0, 4, 8)]
    assert [len(each) for each in pages] == [4, 2, 0]
    assert [*pages[0], *pages[1]] == page["items"]
