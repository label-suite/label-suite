"""Resolutions that are not possible, and that nothing of them is stored (spec exception-pool
"不合法的處置什麼都不寫"; final-exceptions E8, E11).

What is wrong with an answer of his own is told case by case in
``tests/unit/task/test_custom_answer.py``; here is what the route makes of it. What changed since he
read an item is in ``test_exception_replay.py``.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_list import set_config
from tests.support.exceptions import (
    ANN,
    MARKED,
    RELATION,
    ROME,
    Leader,
    answered,
    leader_of,
    leave_open,
)
from tests.support.frozen_settings import default_fragments
from tests.support.review_sending import ONE, kept
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court, span
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

A, B, OWN, OUT = "annotator", "reviewer", "custom", "exclude"
BYPASS = {"decision": "bypass", "reason": "cannot tell"}
OFFICIAL = "official_run"


async def _marked(
    client: httpx.AsyncClient,
    db: AsyncSession,
    spans: list[Any],
    relations: dict[str, Any] | None = None,
    *,
    left: tuple[int, ...],
    kind: Any = OFFICIAL,
    **how: Any,
) -> tuple[Court, Leader]:
    """Return a unit with two entities and a relation whose reviewer had these entities instead."""
    where = await marked_court(client, db, [MARKED], kind=kind, **how)
    [unit] = where.floor.slots
    entities = answered(ENTITIES, {"spans": spans}) | {"decision": "modify", "reason": "made up"}
    await where.jia.sent(unit, {ENTITIES: entities, RELATIONS: relations or BYPASS})
    await leave_open(where, unit, *left)
    return where, leader_of(where.floor)


async def _refused(
    leader: Leader, item: str, action: str, own: Any = None, **how: Any
) -> list[tuple[str, str]]:
    """Send what cannot be stored; return the places and codes. Nothing of it may be repeated."""
    before = (await kept(leader.floor.db)).written()
    response = await leader.send(item, action, own=own, **how)
    body = assert_status(response, 400, "EXCEPTION_INVALID")
    assert body["data"] is None
    assert "CANARY" not in response.text
    assert (await kept(leader.floor.db)).written() == before
    return [(each["field"], each["code"]) for each in body["errors"]]


async def test_only_a_legal_answer_is_stored(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """[04-02-S259] 自訂答案只寫入合法答案: what is wrong is named by its place, and the item
    is still there."""
    _, leader = await _marked(client, account_db, [ANN, ROME], left=(0,))
    [item] = await leader.ids()
    at = "customAnswer.value.spans"

    told = {
        "a label": await _refused(leader, item, OWN, {"spans": [ANN | {"label": "CANARY-x"}]}),
        "an overlap": await _refused(leader, item, OWN, {"spans": [ANN, span("Ann met")]}),
        "a place": await _refused(
            leader, item, OWN, {"spans": [span("Ann") | {"text": "CANARY", "end": 6}]}
        ),
        "no place": await _refused(leader, item, OWN, {"spans": [span("Ann", placed=False)]}),
        "nothing": await _refused(leader, item, OWN, {"spans": []}),
        "a shape": await _refused(leader, item, OWN, {"text": "CANARY"}),
    }

    assert told == {
        "a label": [(f"{at}.0", "unknown_option")],
        "an overlap": [(f"{at}.1", "overlap")],
        "a place": [(f"{at}.0", "text_mismatch")],
        "no place": [(f"{at}.0", "place_required")],
        "nothing": [("customAnswer", "required")],
        "a shape": [("customAnswer.value", "invalid_shape")],
    }
    assert await leader.ids() == [item]
    assert "CANARY" not in caplog.text


async def test_undecidable_is_only_taken_where_the_task_allows_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where = await court(client, account_db, kind=OFFICIAL)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [item] = await leader.ids()
    fragments = default_fragments(ONE)
    fragments[ONE]["allow_bypass"] = False
    await set_config(account_db, where.floor.ready.id, output_configs=fragments)

    assert await _refused(leader, item, OWN, {}) == [("customAnswer", "bypass_not_allowed")]


async def test_after_one_was_left_out_no_answer_of_his_own_is_taken(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S371] 已有一項排除時直接送出自訂答案被拒絕: that one still has no answer, and the
    others may still be decided one by one."""
    _, leader = await _marked(client, account_db, [ANN, ROME], left=(0, 1))
    first, second = await leader.ids()
    await leader.resolve(first, OUT)

    told = (await leader.item(second))["customAnswer"]
    refused = await _refused(leader, second, OWN, {"spans": [ANN]})

    assert told == {"isOffered": False, "refusedBecause": "excluded"}
    assert refused == [("action", "custom_not_offered")]
    assert [e.action for e in (await kept(account_db)).resolutions] == [OUT]
    await leader.resolve(second, B)


async def test_a_dry_run_takes_no_answer_of_his_own(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario, the other reason; what is wrong with the answer is not told any more."""
    _, leader = await _marked(client, account_db, [ANN, ROME], left=(0,), kind="dry_run")
    [item] = await leader.ids()

    for own in ({"spans": [ANN]}, {"text": "CANARY"}, {}):
        assert await _refused(leader, item, OWN, own) == [("action", "custom_not_offered")]


def _relation(end: dict[str, Any], start: dict[str, Any] | None = None) -> dict[str, Any]:
    """Return a relation to an entity, from "Ann" or from another."""
    return {"triples": [RELATION | {"subject": start or RELATION["subject"], "object": end}]}


def _part(word: str, **more: Any) -> dict[str, Any]:
    found = {name: value for name, value in span(word).items() if name != "label"}
    return found | more


AT = "customAnswer.value.triples.0"


async def test_another_output_type_does_not_excuse_an_answer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 自訂答案單獨檢查不看別的類型: the entities are undecidable, and the relations are
    looked at all the same; then what he may say becomes what the entities are."""
    where = await marked_court(client, account_db, [MARKED], kind=OFFICIAL)
    [unit] = where.floor.slots
    await where.jia.sent(unit, dict.fromkeys((ENTITIES, RELATIONS), BYPASS))
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    entities, item = await leader.ids()
    await leader.resolve(entities, B)

    told = [
        await _refused(leader, item, OWN, {"triples": []}),
        await _refused(leader, item, OWN, _relation(_part("Bob")) | {}),
        await _refused(leader, item, OWN, _relation(_part("Bob", start=90, end=93))),
        await _refused(leader, item, OWN, {"triples": [RELATION | {"type": "CANARY-type"}]}),
    ]
    await leader.resolve(item, OWN, own={})

    assert told == [
        [("customAnswer", "required")],
        [(AT, "not_connectable")],
        [(AT, "out_of_text")],
        [(AT, "unknown_option")],
    ]
    outputs = (await kept(account_db)).finals[0].payload["outputs"]
    assert [each["bypassed"] for each in outputs] == [True, True]


async def test_an_end_has_to_be_an_entity_he_was_given(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 關係的兩端要是給過他的實體. "Bob" is open, the reviewer's "Rome" too; "today" is
    no entity. Once "Bob" is taken he may connect it, but not with what he read before."""
    _, leader = await _marked(client, account_db, [ANN, ROME], left=(0, 1, 2))
    of_bob, of_rome, item = await leader.ids()
    wrong = [("a word", _part("today")), ("open", _part("Bob")), ("open too", _part("Rome"))]
    for _, end in wrong:
        assert await _refused(leader, item, OWN, _relation(end)) == [(AT, "not_connectable")]
    without = {"text": "Ann"}
    assert await _refused(leader, item, OWN, _relation(_part("Ann"), without)) == [
        (AT, "place_required")
    ]
    typed = _part("Ann", label="another")
    assert await _refused(leader, item, OWN, _relation(typed)) == [(AT, "not_connectable")]

    await leader.resolve(of_bob, A)
    await leader.resolve(of_rome, OUT)

    # What was settled after what he says he has read was not given to him.
    assert await _refused(leader, item, OWN, _relation(_part("Bob")), revision=0) == [
        (AT, "not_connectable")
    ]
    assert await _refused(leader, item, OWN, _relation(_part("Rome"))) == [(AT, "not_connectable")]
    await leader.resolve(item, OWN, own=_relation(_part("Bob")))
    final = (await kept(account_db)).finals[0].payload
    assert final["outputs"][1]["value"] == _relation(_part("Bob"))


async def test_what_the_arbiter_took_away_was_never_given(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario: the reviewer took "Bob" away and the arbiter took his side."""
    where = await marked_court(client, account_db, [MARKED], kind=OFFICIAL)
    [unit] = where.floor.slots
    entities = answered(ENTITIES, {"spans": [ANN]}) | {"decision": "modify", "reason": "one"}
    await where.jia.sent(unit, {ENTITIES: entities, RELATIONS: BYPASS})
    told = await where.arbiter.unit(unit)
    rulings = [
        {
            **{name: each[name] for name in ("outputType", "itemKey")},
            "choice": choice,
            "reason": "",
        }
        for each, choice in zip(told["arbitration"]["items"], (B, "neither"), strict=True)
    ]
    await where.settle(unit, *rulings)
    leader = leader_of(where.floor)
    [item] = await leader.ids()

    assert (await leader.item(item))["connectableEntities"] == [ANN]
    assert await _refused(leader, item, OWN, _relation(_part("Bob"))) == [(AT, "not_connectable")]


async def test_a_task_of_relations_alone_takes_what_the_dataset_has(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario, its last part: a place the dataset does not have is no entity there."""
    text = "Ann met Bob in Rome today"
    triple = {"e1": _part("Ann"), "rel": _part("met"), "e2": _part("Bob")}
    records = [{"text": text, "triples": each} for each in ([], [triple], [])]
    where = await marked_court(
        client,
        account_db,
        [[answered(RELATIONS, {"triples": [RELATION]})]],
        kind=OFFICIAL,
        records=records,
        roles={"text": "input", "triples": "output"},
    )
    [unit] = where.floor.slots
    await where.jia.sent(unit, {RELATIONS: BYPASS})
    await leave_open(where, unit, 0)
    leader = leader_of(where.floor)
    [item] = await leader.ids()

    assert await _refused(leader, item, OWN, _relation(_part("Rome"))) == [(AT, "not_connectable")]
    await leader.resolve(item, OWN, own=_relation(_part("Ann"), _part("Bob")))
    final = (await kept(account_db)).finals[0].payload
    assert (final["left_out"], final["outputs"][0]["value"]["triples"] != []) == ([], True)


async def test_a_side_that_does_not_fit_is_refused_and_leaving_out_never(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 採用的答案合不起來時平台也擋."""
    wider = span("Bob in")
    where = await marked_court(client, account_db, [MARKED], kind="dry_run")
    [unit] = where.floor.slots
    entities = answered(ENTITIES, {"spans": [ANN, wider]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: entities})
    told = await where.arbiter.unit(unit)
    choices = ("neither", B)
    rulings = [
        {"outputType": e["outputType"], "itemKey": e["itemKey"], "choice": c, "reason": ""}
        for e, c in zip(told["arbitration"]["items"], choices, strict=True)
    ]
    await where.settle(unit, *rulings)
    leader = leader_of(where.floor)
    [item] = await leader.ids()

    assert await _refused(leader, item, A) == [("action", "overlap")]
    await leader.resolve(item, OUT)

    final = (await kept(account_db)).finals[0].payload
    assert final["outputs"][0]["value"] == {"spans": [ANN, wider]}


async def test_an_item_of_nobody_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where = await court(client, account_db)
    leader = leader_of(where.floor)

    response = await leader.send(uuid.uuid4(), A, revision=0)

    assert_status(response, 404, "NOT_FOUND")
