"""What a reviewer reads of a unit the project leader ruled on (spec review-result; leader-rulings
api-contract §getReviewWorkspaceUnit).

A ruling of his is never told as an arbitration. The cards of an arbiter's rulings are in
``test_arbitration_final_card.py``, those of what the pool settled in
``test_exception_final_card.py``.
"""

import json
import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_writes import label
from tests.support.arbitration import annotated_by
from tests.support.leader_rulings import Ruler, let_arbitrate, ruler_of
from tests.support.review_sending import ONE, TEXT, THREE, TWO, kept
from tests.support.review_workspace import rename
from tests.support.ruling import Court, court

pytestmark = pytest.mark.integration

A, B, NEITHER = "annotator", "reviewer", "neither"
OTHER = {**label("negative"), "decision": "modify", "reason": "CANARY-reviewer"}
BYPASS = {"decision": "bypass", "reason": "CANARY-reviewer"}
NO_ARBITER, INVOLVED = "leader_no_arbiter", "leader_arbiters_involved"

each_reason = pytest.mark.parametrize("why", [NO_ARBITER, INVOLVED])


async def _open(client: httpx.AsyncClient, db: AsyncSession, why: str) -> tuple[Court, Ruler]:
    """Return a unit with three items nobody can arbitrate, for this reason, and the leader."""
    where = await court(client, db, outputs=THREE)
    [unit] = where.floor.slots
    await where.jia.sent(unit, {ONE: OTHER, TWO: BYPASS, TEXT: BYPASS})
    if why == NO_ARBITER:
        await let_arbitrate(where.floor)
    else:
        await let_arbitrate(where.floor, where.other.member)
        await annotated_by(db, unit, await where.floor.join(where.other.user_id, "annotator"))
    return where, ruler_of(where.floor)


async def _told(where: Court, unit: uuid.UUID) -> list[dict[str, Any]]:
    """Return the unit as its reviewer and another one read it."""
    return [await who.unit(unit) for who in (where.jia.who, where.arbiter)]


@each_reason
async def test_the_card_of_a_unit_he_settled(
    client: httpx.AsyncClient, account_db: AsyncSession, why: str
) -> None:
    """[04-02-S368] (the platform's part) Four bases, by whose side and by why it was he; the chain
    ends with his ruling. Whatever becomes of the roster later changes nothing of it."""
    where, ruler = await _open(client, account_db, why)
    [unit] = where.floor.slots
    await ruler.rule(unit, A, B, A, reason="CANARY-leader")
    [stored] = (await kept(account_db)).units
    await rename(account_db, stored.ruled_by_membership_id, "Lee")

    before = await _told(where, unit)
    await let_arbitrate(where.floor, where.arbiter.member, where.other.member)
    after = await _told(where, unit)

    assert after == before
    suffix = why.removeprefix("leader_")
    for told in before:
        card = told["finalCard"]
        assert (told["route"], told["ruledAs"]) == ("arbitration", "project_leader")
        assert card["basis"] == [f"leader_annotator_{suffix}", f"leader_reviewer_{suffix}"]
        last = [each["steps"][-1] for each in card["conflicts"]]
        assert [
            (each["role"], each["name"], each["decision"], each["isRuling"]) for each in last
        ] == [("project_leader", "Lee", choice, True) for choice in (A, B, A)]
        steps = [step for each in card["conflicts"] for step in each["steps"][:-1]]
        assert not any(step["isRuling"] for step in steps)
        assert "CANARY" not in json.dumps(told)
        assert "@" not in json.dumps(told)


@each_reason
async def test_a_unit_that_waits_for_the_pool(
    client: httpx.AsyncClient, account_db: AsyncSession, why: str
) -> None:
    """Whoever may look at it reads who ruled of every item, and of one that was resolved since
    that the pool did."""
    where, ruler = await _open(client, account_db, why)
    [unit] = where.floor.slots
    await ruler.rule(unit, A, NEITHER, reason="CANARY-leader")

    waiting = await where.jia.who.unit(unit)
    await ruler.leader.decide(unit, 2, "reviewer", reason="CANARY-pool")
    resolved = await where.jia.who.unit(unit)

    for told, second in ((waiting, why), (resolved, "exception_pool")):
        assert (told["state"], told["route"], told["ruledAs"]) == (
            *("disputed", None, "project_leader"),
        )
        assert [each["by"] for each in told["ruling"]["items"]] == [why, second, why]
        assert told["finalCard"] is None
        assert "CANARY-leader" not in json.dumps(told) and "CANARY-pool" not in json.dumps(told)
    # Before the ruling nobody has.
    assert waiting["ruling"]["pendingCount"] == 2


async def test_his_ruling_and_his_resolution_can_be_told_apart(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 裁定與例外收尾都是專案負責人時分得開: both took the reviewer's side."""
    where, ruler = await _open(client, account_db, NO_ARBITER)
    [unit] = where.floor.slots
    await ruler.rule(unit, B, NEITHER, B)
    await ruler.leader.decide(unit, 2, "reviewer")

    for told in await _told(where, unit):
        card = told["finalCard"]
        assert (told["route"], told["ruledAs"]) == ("exception", "project_leader")
        assert card["basis"] == ["leader_reviewer_no_arbiter", "exception_reviewer"]
        steps = [
            [(step["role"], step["decision"], step["isRuling"]) for step in each["steps"][2:]]
            for each in card["conflicts"]
        ]
        by_him = ("project_leader", B, True)
        assert steps == [
            [by_him],
            [("project_leader", NEITHER, True), ("project_leader", B, False)],
            [by_him],
        ]


async def test_nobody_ruled_on_the_others(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """In dispute, settled by its review, and ruled on by an arbiter: null, null and arbiter."""
    where = await court(client, account_db, slots=3)
    disputed, reviewed, arbitrated = where.floor.slots
    for unit in (disputed, arbitrated):
        await where.jia.sent(unit, {ONE: OTHER})
    await where.jia.sent(reviewed)
    await where.settle(arbitrated)

    told = [(await where.jia.who.unit(unit))["ruledAs"] for unit in where.floor.slots]

    assert told == [None, None, "arbiter"]
