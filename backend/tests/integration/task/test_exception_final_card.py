"""What the reviewers see of what the project leader decided.

Spec review-arbitration "裁定過而等處置的單位只能看"; final-answer "定稿卡寫出結果與依據";
review-result "曾經爭議的項目各有一條責任鏈".

The chain alone is in ``tests/unit/task/test_conflict_chain.py``, the final answers are in
``test_final_answer.py`` beside it.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_writes import label
from tests.support.arbitration import ruled
from tests.support.exceptions import (
    ANN,
    BOB,
    MARKED,
    RELATION,
    ROME,
    answered,
    leader_of,
    leave_open,
)
from tests.support.review_sending import ONE, TEXT, THREE, TWO, kept
from tests.support.review_workspace import Reviewer
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court, span

pytestmark = pytest.mark.integration

A, B, NEITHER, OWN, OUT = "annotator", "reviewer", "neither", "custom", "exclude"
OTHER = {**label("negative"), "decision": "modify", "reason": "CANARY-review"}
BYPASS = {"decision": "bypass", "reason": "CANARY-review"}


def _people(where: Court) -> tuple[Reviewer, Reviewer, Reviewer]:
    """Return the reviewer of the units, the arbiter who ruled and another one."""
    return where.jia.who, where.arbiter, where.other


def _items(told: dict[str, Any]) -> list[tuple[Any, ...]]:
    return [
        (each["outcome"], each["by"], each["value"] and each["value"]["value"])
        for each in told["ruling"]["items"]
    ]


@pytest.mark.parametrize(("action", "outcome"), [(B, "reviewer"), (OUT, "excluded")])
async def test_one_item_fewer_waits(
    client: httpx.AsyncClient, account_db: AsyncSession, action: str, outcome: str
) -> None:
    """Scenario: 收尾一部分之後少一項, for each of the three: the item says what became of it, the
    unit can still only be looked at, and no reason is told."""
    where = await court(client, account_db, outputs=THREE)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: OTHER, TWO: BYPASS, TEXT: BYPASS})
    await leave_open(where, unit, 0, 1)
    before = [await who.unit(unit) for who in _people(where)]

    await leader_of(where.floor).decide(unit, 1, action, reason="CANARY-leader")

    after = [await who.unit(unit) for who in _people(where)]
    value = label("negative")["value"] if action == B else None
    for told, now in zip(before, after, strict=True):
        assert (told["ruling"]["pendingCount"], now["ruling"]["pendingCount"]) == (2, 1)
        assert _items(now) == [
            (outcome, "exception_pool", value),
            ("pending", "arbiter", None),
            ("annotator", "arbiter", {"text": "made up"}),
        ]
        assert (now["state"], now["branch"], now["route"]) == ("disputed", told["branch"], None)
        assert now["arbitration"] is None
        assert "CANARY-leader" not in str(now)


async def test_his_own_answer_is_told_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Of an output type with two items his answer stands with the first; what nobody took is not
    named to whoever had no part in the unit."""
    where = await marked_court(client, account_db, [MARKED], kind="official_run")
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [ANN, ROME]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: review, RELATIONS: BYPASS})
    await leave_open(where, unit, 0, 1, 2)
    mine = {"spans": [span("today")]}
    await leader_of(where.floor).decide(unit, 1, OWN, own=mine)

    told = [await who.unit(unit) for who in _people(where)]

    for each in told:
        assert _items(each) == [
            ("custom", "exception_pool", mine),
            ("custom", "exception_pool", None),
            ("pending", "arbiter", None),
        ]
    named = [[item["item"] for item in each["ruling"]["items"]] for each in told]
    assert named == [[{"spans": [BOB]}, last, None] for last in ({"spans": [ROME]},) * 2 + (None,)]


async def _settled(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Court, uuid.UUID]:
    """Return a unit of three disputes: ruled on, resolved with a side, and left out."""
    where = await court(client, db, outputs=THREE)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: OTHER, TWO: BYPASS, TEXT: BYPASS})
    told = await where.arbiter.unit(unit)
    items = [
        ruled(each["outputType"], each["itemKey"], choice, reason="CANARY-arbiter")
        for each, choice in zip(told["arbitration"]["items"], (NEITHER, A, NEITHER), strict=True)
    ]
    await where.settle(unit, *items)
    leader = leader_of(where.floor)
    await leader.decide(unit, 1, B, reason="CANARY-leader")
    await leader.decide(unit, 3, OUT, reason="CANARY-leader")
    return where, unit


async def test_the_card_says_what_it_rests_on_and_what_was_left_out(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenarios: 收尾的定稿卡寫出依據; 責任鏈接上例外收尾: for each of the three, without a reason,
    an Email or an account."""
    where, unit = await _settled(client, account_db)
    at = [each.resolved_at for each in (await kept(account_db)).resolutions]

    for who in _people(where):
        told = await who.unit(unit)
        card = told["finalCard"]
        assert (told["branch"], told["route"], told["ruling"]) == ("finalized", "exception", None)
        assert card["basis"] == ["arbitration_annotator", "exception_reviewer"]
        assert [(each["value"], each["excluded"]) for each in card["results"]] == [
            (label("negative")["value"], []),
            (told["answer"]["outputs"][1]["value"], []),
            (None, [None]),
        ]
        last = [each["steps"][-1] for each in card["conflicts"]]
        assert [(each["role"], each["decision"]) for each in last] == [
            *(("project_leader", B), ("arbiter", A), ("project_leader", "excluded"))
        ]
        leader = last[0]
        assert leader["name"] and leader["deletedCode"] is None
        when = at[0].replace(tzinfo=None).isoformat(timespec="milliseconds")
        assert leader["at"] == f"{when}Z"
        assert "@" not in str(told)
        assert "CANARY-leader" not in str(told) and "CANARY-arbiter" not in str(told)


async def test_an_answer_of_his_own_comes_behind_the_ruling_it_replaced(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenarios, the other unit; and a relation that left with its entity is told once."""
    where = await marked_court(client, account_db, [MARKED], kind="official_run")
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [ANN, ROME]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: review})
    await leave_open(where, unit, 1)
    mine = {"spans": [ANN, span("today")]}
    await leader_of(where.floor).decide(unit, 2, OWN, own=mine)

    told = [await who.unit(unit) for who in _people(where)]

    for each in told:
        card = each["finalCard"]
        assert card["basis"] == ["exception_custom"]
        assert [result["value"] for result in card["results"]] == [mine, {"triples": []}]
        assert card["leftOut"] == [{"outputType": RELATIONS, "relation": {"triples": [RELATION]}}]
        assert [[s["decision"] for s in row["steps"]] for row in card["conflicts"]] == [
            [None, "modify", A, "custom"],
            [None, "modify", NEITHER, "custom"],
        ]
    # "Rome" was the reviewer's alone, and is not in the answer.
    names = [[row["item"] for row in each["finalCard"]["conflicts"]] for each in told]
    assert names == [[{"spans": [BOB]}, last] for last in ({"spans": [ROME]},) * 2 + (None,)]


async def test_what_only_the_reviewer_had_and_was_left_out_is_told_to_two_alone(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 有一項排除時其餘收尾後仍會定稿 (1): the item is named to whoever had a part in the
    unit; anybody else is only told that something was left out."""
    where = await marked_court(client, account_db, [MARKED])
    [unit] = where.floor.slots
    review = answered(ENTITIES, {"spans": [ANN, ROME]}) | {"decision": "modify", "reason": "x"}
    await where.jia.sent(unit, {ENTITIES: review})
    await leave_open(where, unit, 0, 1)
    leader = leader_of(where.floor)
    await leader.decide(unit, 1, OUT)
    await leader.decide(unit, 2, OUT)

    told = [await who.unit(unit) for who in _people(where)]

    results = [each["finalCard"]["results"] for each in told]
    assert [each[0]["value"] for each in results] == [{"spans": [ANN]}] * 3
    assert [each[0]["excluded"] for each in results] == [
        [{"spans": [BOB]}, last] for last in ({"spans": [ROME]},) * 2 + (None,)
    ]
    assert [each["finalCard"]["basis"] for each in told] == [[]] * 3
    quiet = {name: value for name, value in told[2].items() if name != "fields"}
    assert "Rome" not in str(quiet)
