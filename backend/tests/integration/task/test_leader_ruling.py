"""Ruling on a unit in dispute as the project leader (spec leader-rulings "裁定和仲裁者的留下同樣的
結果"; leader-rulings system-design §確認裁定).

What a ruling leaves is told case by case in ``test_arbitration.py``; here it is that a project
leader's is the same but for who ruled and as what. Sending one again is in
``test_leader_ruling_replay.py``, two at the same time in ``test_leader_ruling_race.py``.
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_writes import label
from tests.support.arbitration import annotated_by, arbitration_body, ruled
from tests.support.exceptions import ANN, MARKED, ROME, answered
from tests.support.failing_writes import failing_commit, writes_of
from tests.support.leader_rulings import RULE, Ruler, let_arbitrate, ruler_of
from tests.support.review_sending import ONE, THREE, TWO, Kept, Sender, kept
from tests.support.review_units import give_unit
from tests.support.review_workspace import Reviewer
from tests.support.ruling import ENTITIES, RELATIONS, Court, court, marked_court
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

A, B, NEITHER = "annotator", "reviewer", "neither"
OTHER = {**label("negative"), "decision": "modify", "reason": "CANARY-reviewer"}
BYPASS = {"decision": "bypass", "reason": "CANARY-reviewer"}


async def _open(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Ruler]:
    """Return a run whose first unit is in dispute with nobody who arbitrates, and its leader."""
    where = await court(client, db, **how)
    kinds = how.get("outputs", (ONE,))
    await where.jia.sent(where.floor.slots[0], dict.fromkeys(kinds, BYPASS))
    await let_arbitrate(where.floor)
    return where, ruler_of(where.floor)


def _events(now: Kept, unit: uuid.UUID) -> list[Any]:
    return [
        each for each in now.events if each.action == "adjudicated" and each.assignment_id == unit
    ]


# --- the same as an arbiter's --------------------------------------------------------------


def _ruler(now: Kept, unit: uuid.UUID) -> set[tuple[str, uuid.UUID]]:
    """Return as what somebody ruled on a unit, and who."""
    votes = [each for each in now.votes if each.assignment_id == unit]
    return {(each.ruled_as, each.ruled_by_membership_id) for each in votes}


def _left(now: Kept, unit: uuid.UUID) -> dict[str, Any]:
    """Return what a ruling left of a unit, without who ruled, as what, and when."""
    votes = [each for each in now.votes if each.assignment_id == unit]
    places = {each.id: each.item_no for each in votes}
    [stored] = [each for each in now.units if each.assignment_id == unit]
    return {
        "votes": [
            (each.item_no, each.output_key, each.item_key, each.item_digest, each.choice)
            + (each.reason,)
            for each in votes
        ],
        "unit": (stored.ruled_at is not None, stored.settled_at is not None),
        "final": [each.payload for each in now.finals if each.assignment_id == unit],
        "events": [
            (each.output_key, each.reason, each.result_snapshot)
            + (each.lead_time_ms, places[each.arbitration_vote_id])
            for each in _events(now, unit)
        ],
    }


@pytest.mark.parametrize(
    "choices",
    [
        pytest.param((A, B, B), id="everything is taken"),
        pytest.param((A, NEITHER, B), id="one is left"),
        pytest.param((B, B, A), id="a relation goes with its entity"),
    ],
)
async def test_it_leaves_what_an_arbiters_ruling_does(
    client: httpx.AsyncClient, account_db: AsyncSession, choices: tuple[str, ...]
) -> None:
    """Scenario: 和仲裁者裁的只差身分: two units alike, the same choices and the same reason."""
    db = account_db
    where = await marked_court(client, db, [MARKED] * 2)
    his, hers = where.floor.slots
    changed = {**answered(ENTITIES, {"spans": [ANN, ROME]}), "decision": "modify"}
    for unit in (his, hers):
        await where.jia.sent(unit, {ENTITIES: changed | {"reason": "x"}, RELATIONS: BYPASS})
    told = await where.arbiter.unit(his)
    items = [
        ruled(each["outputType"], each["itemKey"], choice, reason="the same")
        for each, choice in zip(told["arbitration"]["items"], choices, strict=True)
    ]
    await where.settle(his, *items)
    await let_arbitrate(where.floor)
    ruler = ruler_of(where.floor)

    data = await ruler.rule(hers, *choices, reason="the same")

    now = await kept(db)
    assert _left(now, hers) == _left(now, his)
    assert data == {
        "state": "disputed" if NEITHER in choices else "finalized",
        "exceptionCount": choices.count(NEITHER),
    }
    [(his_part, him)], [(her_part, her)] = (_ruler(now, unit) for unit in (his, hers))
    assert (his_part, her_part) == ("arbiter", "leader_no_arbiter")
    assert {each.actor_task_role for each in _events(now, his)} == {"reviewer"}
    assert {each.actor_task_role for each in _events(now, hers)} == {"project_leader"}
    assert {each.actor_membership_id for each in _events(now, hers)} == {her} != {him}


async def test_neither_goes_to_the_pool(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-03-S295] Scenario: 兩者皆非仍落例外池: it is not skipped because he is the one."""
    where, ruler = await _open(client, account_db, outputs=(ONE, TWO))
    unit = where.floor.slots[0]

    data = await ruler.rule(unit, NEITHER, A)

    assert data == {"state": "disputed", "exceptionCount": 1}
    [row] = (await ruler.pool())["items"]
    assert (row["outputType"], row["ruledAs"], row["arbiter"]) == (ONE, "leader_no_arbiter", None)
    now = await kept(account_db)
    assert (now.units[0].settled_at, now.finals, now.resolutions) == (None, [], [])
    assert await ruler.units() == []
    await ruler.leader.resolve(row["exceptionId"], "reviewer")
    now = await kept(account_db)
    assert now.units[0].settled_at is not None
    assert len(now.finals) == 1


async def test_whoever_reviewed_it_rules_on_it_as_the_leader(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[04-02-S354] Scenario: 負責人裁定自己審過的單位看得出是同一人, what is stored: the review and
    the ruling are of one account, the second as project leader."""
    db = account_db
    where = await court(client, db)
    [unit] = where.floor.slots
    ruler = ruler_of(where.floor)
    himself = await ruler.leader.user_id()
    await let_arbitrate(where.floor)
    mine = await where.floor.join(himself, "reviewer")
    await give_unit(db, unit, mine)
    reviewing = Sender(Reviewer(where.floor, ruler.browser, mine, himself))
    await reviewing.sent(unit, {ONE: OTHER})

    data = await ruler.rule(unit, A)

    now = await kept(db)
    assert data == {"state": "finalized", "exceptionCount": 0}
    [stored] = now.units
    assert stored.reviewer_membership_id == mine != stored.ruled_by_membership_id
    _, *his = [each for each in now.events if each.assignment_id == unit]
    assert [(each.action, each.actor_task_role) for each in his] == [
        ("modified", "reviewer"),
        ("adjudicated", "project_leader"),
    ]
    assert [each.actor_membership_id for each in his] == [mine, stored.ruled_by_membership_id]
    assert {await where.floor.user_of(each.actor_membership_id) for each in his} == {himself}
    assert {each.ruled_as for each in now.votes} == {"leader_no_arbiter"}


async def test_the_reason_why_he_ruled_is_that_of_the_moment(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Every arbiter is a party now; an arbiter who comes later changes nothing of it."""
    db = account_db
    where, ruler = await _open(client, db)
    [unit] = where.floor.slots
    await let_arbitrate(where.floor, where.arbiter.member)
    await annotated_by(db, unit, await where.floor.join(where.arbiter.user_id, "annotator"))

    await ruler.rule(unit, NEITHER)
    await let_arbitrate(where.floor, where.arbiter.member, where.other.member)

    [vote] = (await kept(db)).votes
    assert vote.ruled_as == "leader_arbiters_involved"
    assert [each["ruledAs"] for each in (await ruler.pool())["items"]] == [vote.ruled_as]


# --- what is refused -----------------------------------------------------------------------


async def _refused(
    ruler: Ruler, db: AsyncSession, unit: object, body: Any, status: int, code: str
) -> Any:
    """Send a ruling that is refused and leaves nothing; return the body."""
    before = (await kept(db)).written()
    response = await ruler.ask(RULE, unit=unit, content=body)
    told = assert_status(response, status, code)
    assert told["data"] is None
    assert "CANARY" not in response.text
    assert (await kept(db)).written() == before
    return told


async def test_the_whole_unit_is_ruled_on_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession, caplog: pytest.LogCaptureFixture
) -> None:
    """Every item once and decided, named by its place alone; the same checks as an arbiter's."""
    where, ruler = await _open(client, account_db, outputs=THREE)
    unit = where.floor.slots[0]
    one, two, three = (ruled(kind) for kind in THREE)

    left = await _refused(
        ruler,
        account_db,
        unit,
        arbitration_body([one, two | {"choice": None}, three]),
        400,
        "ARBITRATION_INVALID",
    )
    missing = await _refused(
        ruler,
        account_db,
        unit,
        arbitration_body([one, two, ruled(item_key="CANARY-key")]),
        422,
        "VALIDATION_FAILED",
    )

    assert [(each["field"], each["code"]) for each in left["errors"]] == [
        ("items.1", "ruling_required")
    ]
    assert [(each["field"], each["code"]) for each in missing["errors"]] == [
        ("items.2.itemKey", "unknown_option"),
        ("items", "required"),
    ]
    assert "CANARY" not in caplog.text


async def test_a_failure_on_the_way_leaves_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 裁定途中失敗時什麼都不留: every write in turn, then the commit."""
    where, ruler = await _open(client, account_db, slots=2)
    counted, unit = where.floor.slots
    await where.jia.sent(unit, {ONE: BYPASS})
    engine = app.state.engine.sync_engine
    with writes_of(engine) as writes:
        await ruler.rule(counted)
    body = await ruler.body(unit, reason="CANARY-reason")

    assert writes == [
        "task",
        "task_membership",
        "annotation_review_unit",
        "annotation_arbitration_vote",
        "annotation_review_unit",
        "annotation_final_answer",
        "annotation_history_event",
    ]
    for place in range(1, len(writes) + 1):
        with writes_of(engine, fail_at=place):
            await _refused(ruler, account_db, unit, body, 500, "INTERNAL_ERROR")
    with failing_commit(engine):
        await _refused(ruler, account_db, unit, body, 500, "INTERNAL_ERROR")

    assert (await ruler.rule(unit))["state"] == "finalized"
