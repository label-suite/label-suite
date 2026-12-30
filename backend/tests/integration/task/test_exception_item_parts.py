"""Who is named with an exception and which entities an answer of his own can connect.

Spec exception-pool "讀一項拿得到處置要的一切而且沒有多的"; final-exceptions E8. The other fields
are in ``test_exception_items.py``.
"""

import json
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from tests.support.annotation_list import ok_data
from tests.support.exceptions import (
    ANN,
    BOB,
    ITEM,
    MARKED,
    RELATION,
    ROME,
    answered,
    leader_of,
    leave_open,
    leave_resolved,
)
from tests.support.review_sending import ONE
from tests.support.review_workspace import rename
from tests.support.ruling import ENTITIES, RELATIONS, court, marked_court
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

BYPASS = {"decision": "bypass", "reason": "cannot tell"}


async def test_three_people_are_named_and_told_apart(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Names alone, a code when two share one, and the code of a deleted account; no Email."""
    db = account_db
    where = await court(client, db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [item] = await leader.ids()
    annotator = where.floor.annotators[0].member
    for member, name in (
        (annotator, "王小明"),
        (where.jia.who.member, "陳怡"),
        (where.arbiter.member, "李雅婷"),
    ):
        await rename(db, member, name)
    alone = await leader.item(item)

    await rename(db, where.jia.who.member, "王小明")
    shared = await leader.item(item)
    gone = where.arbiter.user_id
    await db.execute(
        update(User)
        .where(User.id == gone)
        .values(anonymized_code="ABC234", anonymized_at=User.created_at)
    )
    await db.commit()
    deleted = await leader.item(item)

    def names(told: dict[str, Any]) -> list[Any]:
        return [told[part]["name"] for part in ("annotator", "reviewer", "ruler")]

    assert names(alone) == ["王小明", "陳怡", "李雅婷"]
    assert [alone[part]["shortCode"] for part in ("annotator", "reviewer", "ruler")] == [None] * 3
    codes = [shared[part]["shortCode"] for part in ("annotator", "reviewer", "ruler")]
    assert None not in codes[:2] and codes[0] != codes[1] and codes[2] is None
    assert deleted["ruler"] == {
        "name": None,
        "shortCode": None,
        "deletedCode": "ABC234",
        "role": "arbiter",
    }
    for told in (alone, shared, deleted):
        assert "@" not in json.dumps(told)


TRIPLE_TEXT = "Ann met Bob in Rome today"


def _end(word: str, *, placed: bool = True) -> dict[str, Any]:
    """Return an end of a relation as a dataset writes it."""
    if not placed:
        return {"text": word}
    start = TRIPLE_TEXT.index(word)
    return {"text": word, "start": start, "end": start + len(word)}


async def test_a_task_of_relations_alone_offers_what_the_dataset_has(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只有關係的任務給資料集的實體: every end with a place, each once, as the
    annotator is shown them, whoever used it; and none where the dataset has none."""
    db = account_db
    triples = [
        {"e1": _end("Ann"), "rel": _end("met"), "e2": _end("Bob")},
        {"e1": _end("Rome"), "rel": _end("in"), "e2": _end("today")},
        {"e1": _end("Ann"), "rel": _end("in"), "e2": _end("Bob", placed=False)},
    ]
    # The first item is in the ended round.
    records = [
        {"text": TRIPLE_TEXT, "triples": each, "note": "CANARY-note"} for each in ([], triples, [])
    ]
    answer = [answered(RELATIONS, {"triples": [RELATION]})]
    where = await marked_court(
        client,
        db,
        [answer, answer],
        kind="official_run",
        records=records,
        roles={"text": "input", "triples": "output", "note": "unused"},
    )
    for unit in where.floor.slots:
        await where.jia.sent(unit, {RELATIONS: BYPASS})
        await leave_open(where, unit, 0)
    leader = leader_of(where.floor)

    offered = {}
    for item in await leader.ids():
        told = await leader.item(item)
        offered[told["unitId"]] = told["connectableEntities"]
        assert told["customAnswer"]["isOffered"]
        assert "CANARY" not in json.dumps(told)
    seen = {}
    for unit in where.floor.slots:
        [prefill] = ok_data(await where.floor.question(unit))["prefills"]
        ends = [each[end] for each in prefill["value"]["value"] for end in ("first", "second")]
        seen[str(unit)] = {
            (end["position"]["start"], end["position"]["end"]) for end in ends if end["position"]
        }

    first, second = (str(unit) for unit in where.floor.slots)
    assert [each["text"] for each in offered[first]] == ["Ann", "Bob", "Rome", "today"]
    assert {(each["start"], each["end"]) for each in offered[first]} == seen[first]
    assert (offered[second], seen[second]) == ([], set())


async def test_the_entities_to_connect_are_those_that_are_settled(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自訂的關係看給他選的實體, what he is given while another item is open."""
    db = account_db
    answer = list(MARKED)
    where = await marked_court(client, db, [answer], kind="official_run")
    [unit] = where.floor.slots
    changed = answered(ENTITIES, {"spans": [ANN, ROME]}) | {"decision": "modify", "reason": "Rome"}
    await where.jia.sent(unit, {ENTITIES: changed, RELATIONS: BYPASS})
    await leave_open(where, unit, 0, 1, 2)
    leader = leader_of(where.floor)
    of_bob, _, relations = await leader.ids()
    seen = [(await leader.item(relations))["connectableEntities"]]

    await leave_resolved(db, unit, 1)
    seen.append((await leader.item(relations))["connectableEntities"])
    await leave_resolved(db, unit, 2, action="exclude")
    seen.append((await leader.item(relations))["connectableEntities"])

    assert seen == [[ANN], [ANN, BOB], [ANN, BOB]]
    assert_status(await leader.ask(ITEM, item=of_bob), 409, "EXCEPTION_ALREADY_RESOLVED")
