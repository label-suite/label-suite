"""The card of a unit that a ruling settled (spec final-answer "定稿卡寫出結果與依據"; review-result
"曾經爭議的項目各有一條責任鏈"; annotation-arbitration api-contract §getReviewWorkspaceUnit).

The cards of units that a review settled are in ``test_review_final_card.py``.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_writes import label, output
from tests.support.arbitration import ruled
from tests.support.review_sending import ONE, kept
from tests.support.review_workspace import rename
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court, span, span_key

pytestmark = pytest.mark.integration

A, B = "annotator", "reviewer"
ANN, BOB, ROME = span("Ann"), span("Bob"), span("Rome")


def _relation(subject: dict[str, Any], other: dict[str, Any]) -> dict[str, Any]:
    ends = [{key: each[key] for key in ("text", "start", "end")} for each in (subject, other)]
    return {
        "subject": ends[0],
        "relation": {"text": "met", "start": 4, "end": 7},
        "object": ends[1],
    }


async def _connected(client: httpx.AsyncClient, db: AsyncSession, spans: list[Any]) -> Court:
    """Return a unit with two relations, whose reviewer has these entities instead of three."""
    relations = [_relation(ANN, BOB), _relation(ANN, ROME)]
    mine = [
        output(ENTITIES, {"spans": [ANN, BOB, ROME]}),
        output(RELATIONS, {"triples": relations}),
    ]
    where = await marked_court(client, db, [mine])
    changed = {**output(ENTITIES, {"spans": spans}), "reason": "CANARY-reviewer"}
    decided = changed | {"decision": "modify" if len(spans) < 3 else "bypass"}
    await where.jia.sent(where.floor.slots[0], {ENTITIES: decided})
    return where


async def test_the_card_tells_what_it_ended_with_and_what_left_with_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 不列入的關係各一列 (1), as it was kept when the unit was settled."""
    where = await _connected(client, account_db, [ANN, ROME])
    [unit] = where.floor.slots
    await where.settle(unit, ruled(ENTITIES, span_key(BOB), B, reason="CANARY-why"))
    [stored] = (await kept(account_db)).finals

    for who in (where.arbiter, where.other, where.jia.who):
        told = await who.unit(unit)
        card = told["finalCard"]
        assert (told["branch"], told["route"], told["ruling"]) == ("finalized", "arbitration", None)
        assert (card["basis"], card["undecidableWith"]) == (["arbitration_reviewer"], [])
        assert card["leftOut"] == [
            {"outputType": RELATIONS, "relation": {"triples": [_relation(ANN, BOB)]}}
        ]
        assert [each["value"] for each in card["results"]] == [
            each["value"] for each in stored.payload["outputs"]
        ]
        assert [each["value"] for each in card["results"]] == [
            {"spans": [ANN, ROME]},
            {"triples": [_relation(ANN, ROME)]},
        ]
        assert "CANARY" not in str(told)


async def test_the_card_tells_what_is_undecidable_with_another(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 不列入的關係各一列 (2)."""
    where = await _connected(client, account_db, [ANN, BOB, ROME])
    [unit] = where.floor.slots
    await where.settle(unit, ruled(ENTITIES, choice=B))

    card = (await where.arbiter.unit(unit))["finalCard"]

    assert card["undecidableWith"] == [{"outputType": RELATIONS, "source": ENTITIES}]
    assert card["leftOut"] == []
    nothing = {"value": None, "bypassed": True, "bypassReason": "", "excluded": []}
    assert card["results"] == [{"outputType": kind} | nothing for kind in (ENTITIES, RELATIONS)]


async def test_the_chain_goes_on_with_the_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 責任鏈接上仲裁: the reviewer opens it; no reason, no Email."""
    where = await court(client, account_db, outputs=(ONE, "free_text"))
    [unit] = where.floor.slots
    await rename(account_db, where.arbiter.member, "Ada")
    text = {**output("free_text", {"text": "another"}), "decision": "modify"}
    await where.jia.sent(
        unit, {ONE: {**label("negative"), "decision": "modify"}, "free_text": text}
    )
    await where.settle(
        unit, ruled(ONE, choice=B, reason="CANARY-why"), ruled("free_text", choice=A)
    )

    told = await where.jia.who.unit(unit)

    card, now = told["finalCard"], await kept(account_db)
    at = f"{now.votes[0].ruled_at.replace(tzinfo=None).isoformat(timespec='milliseconds')}Z"
    assert [
        [(step["role"], step["decision"]) for step in each["steps"]] for each in card["conflicts"]
    ] == [[("annotator", None), ("reviewer", "modify"), ("arbiter", choice)] for choice in (B, A)]
    for each in card["conflicts"]:
        last = each["steps"][-1]
        assert (last["name"], last["deletedCode"], last["at"]) == ("Ada", None, at)
    assert card["basis"] == ["arbitration_annotator", "arbitration_reviewer"]
    assert "CANARY" not in str(told) and "@example.com" not in str(told)


async def test_what_nobody_took_is_told_to_two_alone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 別的審核員看不到改過的值, after a ruling: unless it was taken."""
    where = await marked_court(client, account_db, [[output(ENTITIES, {"spans": [ANN]})]])
    [unit] = where.floor.slots
    more = {**output(ENTITIES, {"spans": [ANN, BOB, ROME]}), "decision": "modify"}
    await where.jia.sent(unit, {ENTITIES: more})
    await where.settle(unit, ruled(ENTITIES, span_key(BOB), A), ruled(ENTITIES, span_key(ROME), B))

    told = [await who.unit(unit) for who in (where.jia.who, where.arbiter, where.other)]

    items = [[row["item"] for row in each["finalCard"]["conflicts"]] for each in told]
    whole = [{"spans": [BOB]}, {"spans": [ROME]}]
    assert items == [whole, whole, [None, {"spans": [ROME]}]]
    assert "Bob" not in str({key: value for key, value in told[2].items() if key != "fields"})
