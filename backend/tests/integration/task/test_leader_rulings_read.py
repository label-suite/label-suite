"""What a project leader reads of the disputes nobody can arbitrate (spec leader-rulings
"沒有能裁的仲裁者時才開放", "讀得到裁定要的而且沒有多的").

The reviews are sent for real. Who gets in is in ``test_leader_ruling_access.py``, which units are
open for every roster in ``test_leader_ruling_rules.py``.
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_list import exclude_slot
from tests.support.arbitration import annotated_by
from tests.support.datasets import statements
from tests.support.exceptions import ANN, MARKED, ROME, answered
from tests.support.history import add_slot_on, submit_slot
from tests.support.leader_rulings import (
    RULINGS,
    UNIT,
    Ruler,
    let_arbitrate,
    ruler_of,
)
from tests.support.publications import close_account
from tests.support.query_plans import asked_of, run_walked_per_row, scanned_per_row
from tests.support.review_sending import ANSWERS, ONE, THREE, TWO
from tests.support.review_units import add_review_draft, give_unit
from tests.support.review_workspace import rename
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

BYPASS = {"decision": "bypass", "reason": "cannot tell"}


async def _disputed(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Ruler]:
    """Return a run whose units are all in dispute with nobody who arbitrates, and its leader."""
    where = await court(client, db, **how)
    for unit in where.floor.slots:
        await where.jia.sent(unit, dict.fromkeys(how.get("outputs", (ONE,)), BYPASS))
    await let_arbitrate(where.floor)
    return where, ruler_of(where.floor)


async def _dispute(where: Court, unit: uuid.UUID) -> None:
    """Send a review of a unit that takes another span and cannot decide the relations."""
    changed = {**answered(ENTITIES, {"spans": [ANN, ROME]}), "decision": "modify"}
    await where.jia.sent(unit, {ENTITIES: changed | {"reason": "CANARY-reason"}, RELATIONS: BYPASS})


# --- which there are ----------------------------------------------------------------------


async def test_the_list_has_every_unit_nobody_can_arbitrate(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """By item of the dataset and slot, a page at a time; the numbers are those of all pages."""
    db = account_db
    where = await court(client, db, outputs=THREE, slots=3, annotators=2)
    floor = where.floor
    also = await add_slot_on(db, floor.slots[0], floor.annotators[1].member)
    floor.holders[also] = floor.annotators[1]
    assert (await floor.write(also, *(ANSWERS[kind] for kind in THREE))).status_code == 200
    await give_unit(db, also, where.jia.who.member)
    first, second, third = floor.slots
    await where.jia.sent(third, dict.fromkeys(THREE, BYPASS))
    await where.jia.sent(also, {TWO: BYPASS})
    await where.jia.sent(first, {ONE: BYPASS, TWO: BYPASS})
    await where.jia.sent(second)
    await let_arbitrate(floor)
    await rename(db, where.jia.who.member, "陳怡")
    ruler = ruler_of(floor)

    page, last, past = [await ruler.page(limit=2, offset=skipped) for skipped in (0, 2, 4)]

    rows = page["items"] + last["items"]
    assert [(each["unitId"], each["itemCount"]) for each in rows] == [
        *((str(first), 2), (str(also), 1), (str(third), 3))
    ]
    assert past["items"] == []
    for each in (page, last, past):
        assert (each["total"], each["itemCount"], each["opening"]) == (3, 6, "no_arbiter")
        assert [kind["key"] for kind in each["outputTypes"]] == list(THREE)
        assert each["itemNames"] == []
    assert [each["isBlocked"] for each in rows] == [False] * 3
    assert {each["reviewer"]["name"] for each in rows} == {"陳怡"}
    assert rows[0]["sampleId"] == rows[1]["sampleId"] != rows[2]["sampleId"]
    assert "cannot tell" not in json.dumps(page) + json.dumps(last)


async def test_an_excluded_unit_is_gone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where, ruler = await _disputed(client, account_db, slots=2)
    first, second = where.floor.slots

    await exclude_slot(account_db, first)

    left = await ruler.page()
    assert [each["unitId"] for each in left["items"]] == [str(second)]
    assert (left["total"], left["itemCount"]) == (1, 1)
    assert_status(await ruler.ask(UNIT, unit=first), 404, "NOT_FOUND")


async def test_two_of_one_name_on_an_item_are_told_apart(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Whoever annotated it and whoever reviewed it, and only there; never by Email."""
    where, ruler = await _disputed(client, account_db, slots=2, annotators=2)
    await rename(account_db, where.jia.who.member, "王小明")
    await rename(account_db, where.floor.annotators[0].member, "王小明")
    await rename(account_db, where.floor.annotators[1].member, "李雅婷")

    page = await ruler.page()

    first, second = page["items"]
    codes = [first[part]["shortCode"] for part in ("annotator", "reviewer")]
    assert None not in codes and codes[0] != codes[1]
    assert [second[part]["shortCode"] for part in ("annotator", "reviewer")] == [None, None]
    assert "@" not in json.dumps(page)


async def test_no_way_when_the_roster_has_somebody(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S293] Scenario: 名冊非空就沒有負責人裁定: nor that there are any."""
    where, ruler = await _disputed(client, account_db)
    [unit] = where.floor.slots
    assert await ruler.units() == [str(unit)]

    await let_arbitrate(where.floor, where.arbiter.member)

    page = await ruler.page()
    assert (page["items"], page["total"], page["itemCount"]) == ([], 0, 0)
    assert page["opening"] == "none"
    assert_status(await ruler.ask(UNIT, unit=unit), 404, "NOT_FOUND")


async def test_it_is_open_when_every_arbiter_is_a_party(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """One annotated one unit and the other reviewed it; of another unit they are no parties."""
    db = account_db
    where, ruler = await _disputed(client, db, slots=2)
    floor, (mine, _) = where.floor, where.floor.slots
    await let_arbitrate(floor, where.arbiter.member, where.other.member)
    await annotated_by(db, mine, await floor.join(where.arbiter.user_id, "annotator"))
    await give_unit(db, mine, where.other.member)

    page = await ruler.page()

    assert [each["unitId"] for each in page["items"]] == [str(mine)]
    assert (page["total"], page["itemCount"]) == (1, 1)
    assert page["opening"] == "arbiters_involved"


async def test_the_leader_may_be_a_party_himself(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S386] Scenario: 負責人審過的單位自己也能裁定: one he reviewed, one he annotated."""
    db = account_db
    where, ruler = await _disputed(client, db, slots=2)
    floor, (reviewed, annotated) = where.floor, where.floor.slots
    himself = await ruler.leader.user_id()
    await give_unit(db, reviewed, await floor.join(himself, "reviewer"))
    await annotated_by(db, annotated, await floor.join(himself, "annotator"))

    assert await ruler.units() == [str(reviewed), str(annotated)]
    for unit in (reviewed, annotated):
        told = await ruler.unit(unit)
        assert len(told["arbitration"]["items"]) == 1
        assert not told["isBlocked"]


@pytest.mark.parametrize("deleted", [False, True], ids=["disabled", "deleted"])
async def test_an_arbiter_whose_account_cannot_be_used_is_none(
    client: httpx.AsyncClient, account_db: AsyncSession, *, deleted: bool
) -> None:
    """[03-03-S509] Scenario: 帳號不能用的仲裁者不算啟用中."""
    where, ruler = await _disputed(client, account_db)
    [unit] = where.floor.slots
    await let_arbitrate(where.floor, where.arbiter.member)
    assert await ruler.units() == []

    await close_account(account_db, where.arbiter.member, deleted=deleted)

    page = await ruler.page()
    assert [each["unitId"] for each in page["items"]] == [str(unit)]
    assert page["opening"] == "no_arbiter"
    assert (await ruler.unit(unit))["arbitration"] is not None


async def test_the_stages_are_apart(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    where, ruler = await _disputed(client, account_db)
    [unit] = where.floor.slots

    for operation in (RULINGS, UNIT):
        response = await ruler.ask(operation, runType="official_run", unit=unit)
        assert_status(response, 404, "NOT_FOUND")


# --- one unit -----------------------------------------------------------------------------


async def test_a_unit_is_what_an_arbiter_would_get(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The question, the answer, both sides and the reason, field by field; and nothing else."""
    where = await marked_court(client, account_db, [MARKED])
    [unit] = where.floor.slots
    await _dispute(where, unit)
    his = await where.arbiter.unit(unit)
    await let_arbitrate(where.floor)

    told = await ruler_of(where.floor).unit(unit)

    assert told == {
        "unitId": str(unit),
        "fields": his["fields"],
        "answer": his["answer"]["outputs"],
        "reviewRevision": his["reviewRevision"],
        "arbitration": his["arbitration"],
        "hiddenItems": [],
        "isBlocked": False,
    }
    assert len(told["arbitration"]["items"]) == 3
    assert "CANARY-reason" in json.dumps(told)


async def test_a_unit_that_is_not_in_dispute_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """One nobody submitted, one nobody reviewed and one that was settled, all the same."""
    where = await court(client, account_db, slots=2)
    floor, (pending, settled) = where.floor, where.floor.slots
    await where.jia.sent(settled)
    empty = await add_slot_on(account_db, pending, floor.annotators[0].member)
    await let_arbitrate(floor)

    answers = [
        await ruler_of(floor).ask(UNIT, unit=unit)
        for unit in (pending, settled, empty, uuid.uuid4())
    ]

    for response in answers:
        assert_status(response, 404, "NOT_FOUND")
    assert await ruler_of(floor).units() == []


async def test_a_review_nobody_sent_is_nowhere(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S262] Scenario: 裁定時看不到未提交的審核: the same, word for word, as without it."""
    where, ruler = await _disputed(client, account_db)
    [unit] = where.floor.slots
    before = [(await ruler.ask(each, unit=unit)).json()["data"] for each in (RULINGS, UNIT)]

    await add_review_draft(account_db, unit, where.jia.who.member, mark="CANARY-draft")

    after = [(await ruler.ask(each, unit=unit)).json()["data"] for each in (RULINGS, UNIT)]
    assert after == before
    assert "CANARY-draft" not in json.dumps(after)


async def test_of_his_own_item_there_is_only_the_outline(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自己還沒送出的只剩輪廓, what he reads: with a draft as without one."""
    db = account_db
    where = await marked_court(client, db, [MARKED] * 2)
    first, second = where.floor.slots
    for unit in (first, second):
        await _dispute(where, unit)
    before = await where.arbiter.unit(second)
    await let_arbitrate(where.floor)
    ruler = ruler_of(where.floor)
    whole = await ruler.page()
    owed = await ruler.leader.owes(second)

    page, told = await ruler.page(), await ruler.unit(second)

    rows = [dict(each) for each in page["items"]]
    assert [each.pop("isBlocked") for each in rows] == [False, True]
    assert rows == [
        {name: value for name, value in each.items() if name != "isBlocked"}
        for each in whole["items"]
    ]
    assert (page["total"], page["itemCount"]) == (2, 6)
    assert told == {
        "unitId": str(second),
        "fields": before["fields"],
        "answer": None,
        "reviewRevision": None,
        "arbitration": None,
        "hiddenItems": [
            {"outputType": ENTITIES, "count": 2},
            {"outputType": RELATIONS, "count": 1},
        ],
        "isBlocked": True,
    }
    text = json.dumps(told["hiddenItems"]) + json.dumps(page)
    assert not any(word in text for word in ("CANARY-reason", "cannot tell", "Bob", "itemKey"))

    await submit_slot(db, owed)
    assert (await ruler.unit(second))["arbitration"] == before["arbitration"]
    assert not any(each["isBlocked"] for each in (await ruler.page())["items"])


# --- what it costs ------------------------------------------------------------------------


async def test_the_list_reads_no_answer_and_does_not_ask_more_for_more(
    client: httpx.AsyncClient, account_db: AsyncSession, db_engine: AsyncEngine
) -> None:
    """Also with two arbiters who are compared; nothing is gone through again for each unit."""
    db = account_db
    where, ruler = await _disputed(client, db, slots=4)
    floor = where.floor
    asked_for = []
    for arbiters in ((), (where.arbiter.member, where.other.member)):
        await let_arbitrate(floor, *arbiters)
        if arbiters:
            annotator = await floor.join(where.arbiter.user_id, "annotator")
            for unit in floor.slots:
                await annotated_by(db, unit, annotator)
                await give_unit(db, unit, where.other.member)
        for limit in (1, 4):
            with statements(db_engine) as sent, asked_of(db_engine.sync_engine) as asked:
                assert len((await ruler.page(limit=limit))["items"]) == limit
            asked_for.append(len(sent))
            assert not [each for each in sent if "_payload" in each]
            if db_engine.dialect.name == "sqlite":
                async with db_engine.connect() as conn:
                    for each in asked:
                        assert not await conn.run_sync(run_walked_per_row, each)
                        assert not await conn.run_sync(scanned_per_row, each)
    assert asked_for[0] == asked_for[1]
    assert asked_for[2] == asked_for[3]


async def test_the_number_is_that_of_the_last_review(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """A changed review counts and not the one before; the list and the unit agree."""
    where, ruler = await _disputed(client, account_db, outputs=THREE)
    [unit] = where.floor.slots
    assert (await ruler.page())["itemCount"] == 3
    await where.jia.sent(unit, {TWO: BYPASS})

    page, told = await ruler.page(), await ruler.unit(unit)

    assert page["itemCount"] == page["items"][0]["itemCount"] == 1
    assert (told["reviewRevision"], len(told["arbitration"]["items"])) == ("2", 1)
