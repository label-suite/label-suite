"""What a project leader reads of what was left to him (spec exception-pool "例外項只有一份列舉",
"讀一項拿得到處置要的一切而且沒有多的"; final-exceptions api-contract).

The reviews and the rulings are sent for real. Who gets in is in ``test_exception_access.py`` and
what nobody learns in ``test_exception_isolation.py``.
"""

import json
from collections.abc import Mapping
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.support.annotation_list import exclude_slot, member_of, ok_data, set_config
from tests.support.annotation_world import World, annotation_world, world_records
from tests.support.browser import Browser
from tests.support.exceptions import (
    ANN,
    BOB,
    FRAME,
    ITEM,
    ITEMS,
    MARKED,
    RELATION,
    RESOLUTION,
    ROME,
    Leader,
    answered,
    call,
    leader_of,
    leave_open,
    resolution_body,
)
from tests.support.frozen_settings import default_fragments
from tests.support.history import add_slot_on, submit_slot
from tests.support.publications import overview_path
from tests.support.review_sending import ANSWERS, ONE, TEXT, THREE, TWO
from tests.support.review_units import give_unit
from tests.support.review_world import (
    Asking,
    leave_to_the_leader,
    set_up_review,
    units_of_run,
)
from tests.support.ruling import (
    ENTITIES,
    RELATIONS,
    court,
    marked_court,
    span,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, sign_in
from tests.support.task_members import overview

pytestmark = pytest.mark.integration

A, B, NEITHER = "annotator", "reviewer", "neither"
BYPASS = {"decision": "bypass", "reason": "cannot tell"}
SCORES = "multi_dimension"


async def _numbers(leader: Leader) -> tuple[int, int, int, int]:
    """Return how many are left as the list, the frame, the members and the overview have it."""
    floor = leader.floor
    listed = ok_data(await leader.ask(ITEMS, limit=1))["total"]
    pools = (await overview(leader.browser, floor.ready.id))["reviewAssignments"]
    data = ok_data(await leader.browser.request("GET", overview_path(floor.ready.id)))
    shown = {each["key"]: each["actual"] for each in data["progress"]["conditions"]}
    return (
        listed,
        (await leader.frame())["pendingCount"],
        pools["exceptionsPending"],
        shown["exceptionsResolved"],
    )


async def _in_pages(leader: Leader, size: int) -> list[dict[str, Any]]:
    """Return every row, page by page; the page after the last is empty."""
    rows: list[dict[str, Any]] = []
    while page := ok_data(await leader.ask(ITEMS, limit=size, offset=len(rows)))["items"]:
        rows += page
    return rows


async def test_the_list_and_every_number_agree(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 清單和數字永遠相同: an item of two annotators with three exceptions, one more of
    another; then one is resolved and a slot excluded."""
    db = account_db
    where = await court(client, db, outputs=THREE, slots=2, annotators=2)
    leader, floor = leader_of(where.floor), where.floor
    also = await add_slot_on(db, floor.slots[0], floor.annotators[1].member)
    floor.holders[also] = floor.annotators[1]
    sent = await floor.write(also, *(ANSWERS[kind] for kind in THREE))
    assert sent.status_code == 200, sent.text
    await give_unit(db, also, where.jia.who.member)
    first, other = floor.slots
    units = (first, also, other)
    assert await _numbers(leader) == (0, 0, 0, 0)
    assert (await leader.frame())["firstId"] is None
    for unit, left in zip(units, ((0, 2), (1,), (0,)), strict=True):
        await where.jia.sent(unit, dict.fromkeys(THREE, BYPASS))
        await leave_open(where, unit, *left)

    rows = await _in_pages(leader, 2)

    assert [each["position"] for each in rows] == [1, 2, 3, 4]
    assert [(each["unitId"], each["outputType"]) for each in rows] == [
        *((str(first), ONE), (str(first), TEXT), (str(also), TWO), (str(other), ONE))
    ]
    assert [each["itemExceptionCount"] for each in rows] == [3, 3, 3, 1]
    assert await _numbers(leader) == (4, 4, 4, 4)
    assert (await leader.frame())["firstId"] == rows[0]["exceptionId"]
    await leader.decide(first, 1)
    left = await leader.rows()
    assert [each["exceptionId"] for each in left] == [each["exceptionId"] for each in rows[1:]]
    assert [each["itemExceptionCount"] for each in left] == [2, 2, 1]
    assert await _numbers(leader) == (3, 3, 3, 3)
    await exclude_slot(db, first)
    assert await leader.ids() == [each["exceptionId"] for each in rows[2:]]
    assert await _numbers(leader) == (2, 2, 2, 2)


async def test_a_stage_has_its_own(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    """The dry run's do not count in the official run, which has not begun: not found."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [item] = await leader.ids()

    for operation in (ITEMS, ITEM, FRAME):
        response = await leader.ask(operation, runType="official_run", item=item)
        assert_status(response, 404, "NOT_FOUND")


async def test_a_row_says_which_item_it_is(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 清單說得出是哪一項: one only the annotator has, one only the reviewer has, a whole
    output type, and an item the leader still has to annotate himself."""
    db = account_db
    answers = [MARKED] * 2
    where = await marked_court(client, db, answers)
    first, second = where.floor.slots
    changed = {ENTITIES: {**answered(ENTITIES, {"spans": [ANN, ROME]}), "decision": "modify"}}
    changed[ENTITIES]["reason"] = "Rome, not Bob"
    for unit in (first, second):
        await where.jia.sent(unit, changed | {RELATIONS: BYPASS})
        await leave_open(where, unit, 0, 1, 2)
    leader = leader_of(where.floor)
    owed = await leader.owes(second)

    rows = await leader.rows()

    assert [(each["outputType"], each["item"], each["isBlocked"]) for each in rows] == [
        (ENTITIES, {"spans": [BOB]}, False),
        (ENTITIES, {"spans": [ROME]}, False),
        (RELATIONS, None, False),
        *[(kind, None, True) for kind in (ENTITIES, ENTITIES, RELATIONS)],
    ]
    assert all("Rome, not Bob" not in json.dumps(each) for each in rows)
    assert (await leader.frame())["firstId"] == rows[0]["exceptionId"]
    assert (await leader.frame())["pendingCount"] == 6
    await submit_slot(db, owed)
    assert all(not each["isBlocked"] and each["item"] != "" for each in await leader.rows())


async def test_a_score_says_its_dimension(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    fragment = default_fragments(SCORES)[SCORES]
    names = [each["name"] for each in fragment["dimensions"]]
    two = {"scores": [{"dimension": name, "value": 2} for name in names]}
    where = await marked_court(client, db, [[answered(SCORES, two)]])
    [unit] = where.floor.slots
    other = {"scores": [{"dimension": names[0], "value": 3}, *two["scores"][1:]]}
    await where.jia.sent(
        unit, {SCORES: {**answered(SCORES, other), "decision": "modify", "reason": "three"}}
    )
    await leave_open(where, unit, 0)

    [row] = await leader_of(where.floor).rows()

    assert row["item"] == {"scores": [{"dimension": names[0], "value": 2}]}


async def test_an_item_has_everything_and_exactly_the_listed_fields(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一項的欄位恰好是列出的: what the reviewer had marked before he could not decide
    and a review nobody sent are nowhere."""
    db = account_db
    answer = list(MARKED)
    where = await marked_court(client, db, [answer])
    [unit] = where.floor.slots
    changed = answered(ENTITIES, {"spans": [ANN, span("today")]}) | BYPASS
    other_way = {"triples": [RELATION | {"object": {"text": "Rome", "start": 15, "end": 19}}]}
    dropped = answered(RELATIONS, other_way) | {"decision": "modify", "reason": "to Rome"}
    await where.jia.sent(unit, {ENTITIES: changed, RELATIONS: dropped})
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    first, second = await leader.ids()

    told, other = await leader.item(first), await leader.item(second)

    assert set(told) == {
        *("exceptionId", "unitId", "datasetItemId", "sampleId", "position", "item", "answer"),
        *("annotator", "reviewer", "ruler", "rulingReason", "resolutionRevision", "openItem"),
        *("items", "agreedRelations", "settledCustom", "connectableEntities", "customAnswer"),
    }
    without_question = {name: value for name, value in told.items() if name != "item"}
    assert "today" not in json.dumps(without_question)
    assert [each["value"] for each in told["answer"]] == [each["value"] for each in answer]
    assert told["items"][0] == {
        "outputType": ENTITIES,
        "isWhole": True,
        "annotator": {"kind": "value", "value": answer[0]["value"], "relationUses": []},
        "reviewer": {"kind": "undecidable", "value": None, "relationUses": []},
        "reviewerDecision": "bypass",
        "reviewerReason": "cannot tell",
        "outcome": "pending",
    }
    assert told["items"][1]["annotator"]["relationUses"] == [
        {"index": 0, "ends": ["subject", "object"]}
    ]
    assert (told["openItem"], other["openItem"]) == (0, 1)
    assert (told["position"], other["position"]) == (1, 2)
    assert told["rulingReason"] == "neither fits"
    assert told["ruler"]["role"] == "arbiter"
    # A dry run: no answer of his own, so nothing to connect either.
    assert told["customAnswer"] == {"isOffered": False, "refusedBecause": "dry_run"}
    assert other["connectableEntities"] is None


async def test_what_was_decided_so_far_comes_with_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    where = await court(client, db, outputs=THREE, kind="official_run")
    [unit] = where.floor.slots
    await where.jia.sent(unit, dict.fromkeys(THREE, BYPASS))
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    first, second = await leader.ids()
    before = await leader.item(second)

    await leader.decide(unit, 1, "custom", own={})
    after = await leader.item(second)

    assert [each["outcome"] for each in before["items"]] == ["pending", "pending", "annotator"]
    assert [each["outcome"] for each in after["items"]] == ["custom", "pending", "annotator"]
    assert (before["resolutionRevision"], after["resolutionRevision"]) == (0, 1)
    assert after["settledCustom"] == [{"outputType": ONE, "value": None, "bypassed": True}]
    assert after["customAnswer"] == {"isOffered": True, "refusedBecause": None}
    body = assert_status(await leader.ask(ITEM, item=first), 409, "EXCEPTION_ALREADY_RESOLVED")
    assert body["data"] is None


async def test_a_question_without_a_text_has_no_summary(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    where = await court(client, db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [before] = await leader.rows()

    await set_config(db, where.floor.ready.id, field_role_map={"text": "output"})

    [after] = await leader.rows()
    assert before["summary"] and after["summary"] is None
    assert (await leader.item(after["exceptionId"]))["item"] == []


CONFIG = {"field_role_map": {"text": "input", "id": "evidence"}}
LOCALES = ("zh-TW", "en")


async def _everything(world: World, names: Mapping[str, str], who: str | Browser) -> dict[str, str]:
    """Do everything a project leader can in both languages, and everything that is refused."""
    asking = Asking(world, names, who, call)
    ids = [key for key, name in names.items() if name.startswith("<exception")]
    for locale in LOCALES:
        for stage in ("dry_run", "official_run"):
            await asking.ask(FRAME, runType=stage, locale=locale)
            for offset in range(0, len(ids) + 1, 2):
                how = {"limit": 2, "offset": offset, "locale": locale}
                await asking.ask(ITEMS, runType=stage, **how)
        for item in ids:
            await asking.ask(ITEM, item=item, locale=locale)
            wrong = resolution_body("custom", customAnswer={"value": None, "bypassed": True})
            await asking.ask(RESOLUTION, item=item, content=wrong, note="custom", locale=locale)
        await asking.ask(ITEM, locale=locale)
        await asking.ask(ITEM, item="CANARY-ANSWER", locale=locale)
        await asking.ask(ITEM, item=ids[0], runType="gold", locale=locale)
        await asking.ask(ITEMS, limit=0, locale=locale)
    # The last thing: each of them once, and once more.
    for item in ids:
        for note in ("first", "again"):
            await asking.ask(RESOLUTION, item=item, content=resolution_body("reviewer"), note=note)
    return asking.told


async def test_nobody_who_leads_can_tell_that_there_is_a_test_set(
    app: FastAPI, migrated_engine: AsyncEngine
) -> None:
    """[04-02-S313] 哪一個角色都看不出測試集: (3) a project leader and (4) one who annotates too, in
    two worlds that differ in nothing but a test set. The annotator and the reviewer are in
    ``test_annotation_isolation.py`` and ``test_review_isolation.py``."""
    told: list[list[dict[str, str]]] = []
    for with_test_set in (False, True):
        file = world_records(with_test_set=with_test_set)
        async with annotation_world(app, migrated_engine, file, config=CONFIG) as world:
            names = await set_up_review(world)
            names |= await leave_to_the_leader(world, 0, 6)
            # One of them is on an item he still has to annotate himself.
            mail = "leader-who-annotates@example.com"
            himself = await member_of(world.db, world.task_id, mail, "annotator")
            await add_slot_on(world.db, (await units_of_run(world.db))[0][0], himself)
            alone = await sign_in(
                world.http, world.db, "alone@example.com", Role(world.task_id, "project_leader")
            )
            told.append(
                [await _everything(world, names, who) for who in ("leader who annotates", alone)]
            )

    plain, marked = told
    assert marked == plain
    for seen in marked:
        assert {"200", "400", "404", "409", "422"} <= {text[:3] for text in seen.values()}
    everything = "".join(text for seen in marked for text in seen.values())
    for shown in ("公開的文字", "ASP-0", "仲裁的人"):
        assert shown in everything
    for hidden in ("CANARY", "gold", "split", "train"):
        assert hidden not in everything.replace("CANARY-ANSWER' ", "")
