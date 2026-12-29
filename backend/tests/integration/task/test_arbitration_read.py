"""What a unit in dispute tells whoever opens it, before and after a ruling (annotation-arbitration
api-contract §getReviewWorkspaceUnit).

Covers "裁定過而等處置的單位只能看" of the spec review-arbitration and "每一種情況只給列出的內容" of
review-workspace-access.

Which branch opens is in ``test_arbitration_rules.py``, and what is in dispute is told case by case
in ``tests/unit/task/test_dispute_items.py``.
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationRecord
from tests.support.annotation_list import set_config
from tests.support.annotation_writes import label, output
from tests.support.arbitration import ruled
from tests.support.invented_outputs import served_catalog
from tests.support.review_floor import add_floor
from tests.support.review_list import make_arbiter
from tests.support.review_sending import ONE, TEXT, THREE, TWO
from tests.support.review_units import review_unit
from tests.support.review_workspace import Reviewer, as_reviewer, decision
from tests.support.ruling import ENTITIES, Court, court, marked_court, span, span_key
from tests.unit.task.test_answer_check import _made_up
from tests.unit.task.test_dispute_items import reviewed, stored
from tests.unit.task.test_final_answer_cases import CASES, TASKS

pytestmark = pytest.mark.integration

A, B, NEITHER = "annotator", "reviewer", "neither"
CHANGED = {**label("negative"), "decision": "modify", "reason": "CANARY-first"}
UNDECIDED = {"decision": "bypass", "reason": "CANARY-second"}


def _value(value: Any) -> dict[str, Any]:
    return {"kind": "value", "value": value, "relationUses": []}


# --- before the ruling ------------------------------------------------------------------


async def test_what_is_in_dispute_is_worked_out_at_every_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S246] 爭議項不存起來: twice the same, and another one after the review changed."""
    where = await court(client, account_db, outputs=(ONE, TWO))
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: CHANGED})

    first, second = [await where.arbiter.unit(unit) for _ in range(2)]
    await where.jia.sent(unit, {TWO: UNDECIDED})
    third = await where.arbiter.unit(unit)

    assert first == second
    assert first["arbitration"] == {
        "items": [
            {
                "outputType": ONE,
                "itemKey": "whole",
                "isWhole": True,
                "annotator": _value(label()["value"]),
                "reviewer": _value(label("negative")["value"]),
                "reviewerDecision": "modify",
                "reviewerReason": "CANARY-first",
            }
        ],
        "agreedRelations": [],
    }
    assert (first["branch"], first["reviewRevision"], first["ruling"]) == ("arbitration", "1", None)
    [item] = third["arbitration"]["items"]
    assert (item["outputType"], item["reviewer"]["kind"], third["reviewRevision"]) == (
        TWO,
        "undecidable",
        "2",
    )


async def test_every_case_of_the_shared_list_comes_through_the_real_route(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 預覽用真的回應算也相同: the browser's input of every case is what a page gets."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0] * len(CASES), slots=0, kind="dry_run"
    )
    who = await as_reviewer(client, floor, floor.reviewers[1])
    told: dict[str, dict[str, Any]] = {}
    with served_catalog(app, _made_up()):
        for slot, case in zip(floor.prepared, CASES, strict=True):
            task = TASKS[case["task"]]
            await set_config(
                db, floor.ready.id, outputs=task["outputs"], output_configs=task["settings"]
            )
            payload = {"outputs": [stored(each) for each in case["answer"]]}
            record = AnnotationRecord
            await db.execute(
                update(record).where(record.assignment_id == slot).values(answer_payload=payload)
            )
            decided = {"outputs": [reviewed(each) for each in case["review"]]}
            await review_unit(db, slot, floor.reviewers[0], decided=decided)

            unit = told[case["name"]] = await who.unit(slot)

            assert unit["arbitration"] == case["arbitration"], case["name"]
            answers = [
                {name: value for name, value in each.items() if name != "answerMark"}
                for each in unit["answer"]["outputs"]
            ]
            assert answers == case["answer"], case["name"]
    _differ_in_one_end(told)


def _differ_in_one_end(told: dict[str, dict[str, Any]]) -> None:
    """Assert that what he marked before he could not decide shows in nothing but one end."""
    for name in (
        "a relation of the reviewer {} an entity he marked before he could not decide",
        "one of two relations of a whole output type, {} the entity it uses",
    ):
        pair = [dict(told[name.format(each)]) for each in ("with", "without")]
        for unit in pair:
            for own in ("unitId", "datasetItemId", "fields"):
                del unit[own]
            unit["answer"] = unit["answer"]["outputs"]
        one, two = (json.dumps(unit, ensure_ascii=False) for unit in pair)
        assert one != two
        assert one == two.replace('["subject"]', '["subject", "object"]')


async def test_a_change_that_was_not_sent_cannot_be_seen(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S255] 草稿不入仲裁視野: neither in the unit nor in the list; the tab is #1351's."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: CHANGED})

    async def seen() -> list[Any]:
        who = where.arbiter
        return [await who.unit(unit), await who.column(), await who.frame()]

    before = await seen()
    # The page keeps it to itself: a unit that was reviewed takes no draft.
    saved = await where.jia.who.save(unit, decision(chosen="bypass"), revision="none")

    assert saved.status_code == 409
    assert await seen() == before


async def test_only_who_can_rule_gets_the_two_sides(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where = await court(client, account_db, reviewers=2)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: CHANGED})
    stranger = await as_reviewer(client, where.floor, where.floor.reviewers[1])

    for who in (where.jia.who, stranger):
        told = await who.unit(unit)
        assert (told["arbitration"], told["ruling"]) == (None, None)
    assert "CANARY" not in str(await stranger.unit(unit))


# --- after the ruling -------------------------------------------------------------------


async def _ruled(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Court, uuid.UUID, Reviewer]:
    """Return a unit whose three items went each its own way, and a reviewer without a part."""
    where = await court(client, db, outputs=THREE, reviewers=2)
    [unit] = where.floor.slots
    text = {**output(TEXT, {"text": "CANARY-text"}), "decision": "modify"}
    await where.jia.sent(unit, {ONE: CHANGED, TWO: UNDECIDED, TEXT: text})
    await where.settle(
        unit,
        ruled(ONE, choice=A, reason="CANARY-why"),
        ruled(TWO, choice=B),
        ruled(TEXT, choice=NEITHER),
    )
    return where, unit, await as_reviewer(client, where.floor, where.floor.reviewers[1])


def _items(told: dict[str, Any]) -> list[tuple[Any, ...]]:
    ruling = told["ruling"]
    assert all(each["by"] == "arbiter" and each["isWhole"] for each in ruling["items"])
    assert all(each["item"] is None for each in ruling["items"])
    return [(each["outputType"], each["outcome"], each["value"]) for each in ruling["items"]]


async def test_a_unit_that_waits_for_the_leader_can_only_be_looked_at(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 裁定後等處置的單位只能看 (04-02-S481), what each of the three is given."""
    where, unit, _ = await _ruled(client, account_db)

    for who, branch in (
        (where.arbiter, "ruled"),
        (where.other, "ruled"),
        (where.jia.who, "own_dispute"),
    ):
        told = await who.unit(unit)
        assert (told["branch"], told["state"], told["arbitration"]) == (branch, "disputed", None)
        assert (told["reviewRevision"], told["entities"], told["draft"]) == (None, [], None)
        assert told["ruling"]["pendingCount"] == 1
        assert _items(told) == [
            (ONE, "annotator", _value(label()["value"])),
            (TWO, "reviewer", {"kind": "undecidable", "value": None, "relationUses": []}),
            (TEXT, "pending", None),
        ]
        assert (told["review"] is not None) is (who is where.jia.who)
        assert "CANARY-why" not in str(told) and str(where.arbiter.member) not in str(told)


async def test_what_each_branch_gets_after_a_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一種畫面拿得到的, those of a unit that waits for the leader, and an arbiter who
    annotated it: before and after, he gets no more than the reason he cannot rule."""
    where = await court(client, account_db)
    floor, [slot] = where.floor, where.floor.slots
    account = await floor.user_of(floor.annotators[0].member)
    member = await floor.join(account)
    await make_arbiter(floor, member)
    annotated = Reviewer(floor, floor.annotators[0].browser, member, account)
    await where.jia.sent(slot, {"single_label": {"decision": "bypass"}})
    people = {
        "ruled": where.arbiter,
        "own_dispute": where.jia.who,
        "annotated": annotated,
    }
    before = await annotated.unit(slot)
    own = await where.jia.who.unit(slot)
    await where.settle(slot, ruled(choice="neither"))

    assert (before["branch"], before["arbitration"], before["ruling"]) == ("annotated", None, None)
    assert own["reviewRevision"] == "1"
    for branch, who in people.items():
        told = await who.unit(slot)
        assert (told["branch"], set(told)) == (branch, set(before))
        assert told["ruling"] is not None
        assert [told[name] for name in ("arbitration", "reviewRevision", "draft")] == [None] * 3
        assert (told["entities"], told["route"], told["finalCard"]) == ([], None, None)
        assert (told["review"] is not None) is (branch == "own_dispute")
        assert told["fields"] == before["fields"]


async def test_everybody_sees_what_became_of_a_settled_unit(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 仲裁定案對所有人可見, in the card; not what was not taken, nor any reason."""
    where = await court(client, account_db, outputs=(ONE, TWO), reviewers=2)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: CHANGED, TWO: UNDECIDED})
    await where.settle(unit, ruled(ONE, choice=A, reason="CANARY-why"), ruled(TWO, choice=B))
    stranger = await as_reviewer(client, where.floor, where.floor.reviewers[1])

    told = await stranger.unit(unit)

    assert (told["branch"], told["route"], told["ruling"]) == ("finalized", "arbitration", None)
    assert told["finalCard"]["results"] == [
        label() | {"excluded": []},
        output(TWO, bypassed=True) | {"excluded": []},
    ]
    for word in ("CANARY", "negative"):
        assert word not in str(told)


async def test_everybody_sees_what_became_of_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S253] 仲裁定案對所有人可見, while something is left to the leader; not what was not
    taken, nor any reason."""
    where, unit, stranger = await _ruled(client, account_db)

    told = await stranger.unit(unit)

    assert (told["branch"], told["review"]) == ("not_assigned", None)
    assert _items(told) == _items(await where.arbiter.unit(unit))
    for word in ("CANARY", "negative"):
        assert word not in str(told)


async def test_what_only_the_reviewer_had_and_nobody_took_is_told_to_two_alone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Whoever reviewed the unit and whoever ruled on it; the others hear the output type."""
    ann, bob, rome = span("Ann"), span("Bob"), span("Rome")
    where = await marked_court(client, account_db, [[output(ENTITIES, {"spans": [ann]}), label()]])
    [unit] = where.floor.slots
    more = {**output(ENTITIES, {"spans": [bob, rome]}), "decision": "modify"}
    await where.jia.sent(unit, {ENTITIES: more, ONE: CHANGED})
    await where.settle(
        unit,
        ruled(ENTITIES, span_key(ann), B),
        ruled(ENTITIES, span_key(bob), A),
        ruled(ENTITIES, span_key(rome), B),
        ruled(ONE, choice=NEITHER),
    )

    def items(told: dict[str, Any]) -> list[Any]:
        return [(each["item"], each["value"]) for each in told["ruling"]["items"][:3]]

    absent = {"kind": "absent", "value": None, "relationUses": []}
    whole = [
        ({"spans": [ann]}, absent),
        ({"spans": [bob]}, absent),
        ({"spans": [rome]}, _value({"spans": [rome]})),
    ]
    masked = [whole[0], (None, absent), whole[2]]
    for who, seen in ((where.jia.who, whole), (where.arbiter, whole), (where.other, masked)):
        assert items(await who.unit(unit)) == seen


async def test_relations_say_no_more_of_their_entities_once_there_is_a_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """There is nothing left to work out in advance."""
    ann, bob = span("Ann"), span("Bob")
    ends = [{key: each[key] for key in ("text", "start", "end")} for each in (ann, bob)]
    relation = {
        "subject": ends[0],
        "relation": {"text": "met", "start": 4, "end": 7},
        "object": ends[1],
    }
    kind = "relation_identification"
    mine = [output(ENTITIES, {"spans": [ann, bob]}), output(kind, {"triples": [relation]})]
    where = await marked_court(client, account_db, [mine])
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ENTITIES: UNDECIDED, kind: UNDECIDED})
    [_, before] = (await where.arbiter.unit(unit))["arbitration"]["items"]
    await where.settle(unit, ruled(ENTITIES, choice=NEITHER), ruled(kind, choice=A))

    [_, after] = (await where.arbiter.unit(unit))["ruling"]["items"]

    assert before["annotator"]["relationUses"] == [{"index": 0, "ends": ["subject", "object"]}]
    assert after["value"] == _value({"triples": [relation]})
