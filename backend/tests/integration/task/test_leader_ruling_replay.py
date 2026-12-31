"""Sending a project leader's ruling again, and coming too late (spec leader-rulings "變了就不寫入，
重送得到同樣的結果").

Two who are really there at the same time are in ``test_leader_ruling_race.py``.
"""

import uuid
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.tasks import add_membership
from tests.support.annotation_list import ok_data
from tests.support.arbitration import arbitration_body, ruled
from tests.support.closing import assert_last_action_replays, run_state
from tests.support.leader_rulings import RULE, Ruler, let_arbitrate, ruler_of
from tests.support.lifecycle import closure, send_closure
from tests.support.pause import read_during
from tests.support.review_sending import ONE, TWO, kept, running_of
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

BYPASS = {"decision": "bypass", "reason": "CANARY-reviewer"}
A, B, NEITHER = "annotator", "reviewer", "neither"


async def _open(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Ruler]:
    """Return a run whose first unit is in dispute with nobody who arbitrates, and its leader."""
    where = await court(client, db, **how)
    kinds = how.get("outputs", (ONE,))
    await where.jia.sent(where.floor.slots[0], dict.fromkeys(kinds, BYPASS))
    await let_arbitrate(where.floor)
    return where, ruler_of(where.floor)


async def _send(ruler: Ruler, unit: uuid.UUID, body: dict[str, Any]) -> dict[str, Any]:
    return ok_data(await ruler.ask(RULE, unit=unit, content=body))


async def _refused(ruler: Ruler, db: AsyncSession, unit: object, body: Any, code: str) -> None:
    before = (await kept(db)).written()
    response = await ruler.ask(RULE, unit=unit, content=body)
    assert_status(response, 409, code)
    assert "CANARY" not in response.text
    assert (await kept(db)).written() == before


# --- again ---------------------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_the_ruling_that_ended_the_run_can_be_sent_again(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, kind: str
) -> None:
    """Scenario: 負責人裁定重送不多寫: the unit is settled, the round is over, and there is an
    arbiter by now."""
    where, ruler = await _open(audit_client, audit_db, kind=kind)
    [unit] = where.floor.slots
    body = await ruler.body(unit, reason="why")
    running = await running_of(audit_db, where.floor)

    first = await _send(ruler, unit, body)
    if kind == "official_run":
        done = await send_closure(ruler.browser, where.floor.ready.id, closure("completed"))
        assert done.status_code == 201, done.text
    before = (await kept(audit_db)).written()

    async def again() -> dict[str, Any]:
        return await _send(ruler, unit, body)

    assert first == {"state": "finalized", "exceptionCount": 0}
    assert await assert_last_action_replays(audit_db, running, again) == first
    assert (await kept(audit_db)).written() == before
    await let_arbitrate(where.floor, where.arbiter.member)
    assert await again() == first
    assert (await kept(audit_db)).written() == before
    assert (await run_state(audit_db, running)).status == (
        "waiting_iaa_confirmation" if kind == "dry_run" else "completed"
    )


async def test_only_the_content_makes_it_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario, while it waits for the pool: another order is the same; another reason,
    another choice and another review are not."""
    where, ruler = await _open(client, account_db, outputs=(ONE, TWO))
    [unit] = where.floor.slots
    one, two = ruled(ONE, choice=NEITHER, reason="why"), ruled(TWO, choice=A)
    first = await _send(ruler, unit, arbitration_body([one, two]))
    before = (await kept(account_db)).written()

    again = arbitration_body([two, one], startedAt="2026-12-20T01:00:00.000Z", leadTimeMs=None)
    assert await _send(ruler, unit, again) == first == {"state": "disputed", "exceptionCount": 1}

    assert (await kept(account_db)).written() == before
    for body in (
        arbitration_body([one | {"reason": "another"}, two]),
        arbitration_body([one, two | {"choice": B}]),
        arbitration_body([one, two], "2"),
        arbitration_body([one]),
    ):
        await _refused(ruler, account_db, unit, body, "ARBITRATION_ALREADY_RULED")


async def test_the_same_ruling_of_somebody_else_is_none_of_his(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Of another leader, and of himself as an arbiter: somebody ruled on it already."""
    db = account_db
    where = await court(client, db, slots=2)
    first, second = where.floor.slots
    for unit in (first, second):
        await where.jia.sent(unit, {ONE: BYPASS})
    await add_membership(
        db, task_id=where.floor.ready.id, user_id=where.arbiter.user_id, task_role="project_leader"
    )
    await db.commit()
    await where.settle(second, ruled(reason="why"))
    await let_arbitrate(where.floor)
    ruler, also = ruler_of(where.floor), Ruler(where.floor, where.arbiter.browser)
    body = arbitration_body([ruled(reason="why")])
    await _send(ruler, first, body)

    await _refused(also, db, first, body, "ARBITRATION_ALREADY_RULED")
    await _refused(also, db, second, body, "ARBITRATION_ALREADY_RULED")


@pytest.mark.parametrize("ends", [False, True], ids=["the round goes on", "the round is over"])
async def test_it_is_the_same_after_what_it_left_was_resolved(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, *, ends: bool
) -> None:
    """Scenario: 例外收尾之後重送仍是第一次的結果: two were left and resolved, through the real
    route; the unit is settled by now."""
    where, ruler = await _open(audit_client, audit_db, outputs=(ONE, TWO), slots=1 if ends else 2)
    unit = where.floor.slots[0]
    body = await ruler.body(unit, NEITHER, reason="why")
    running = await running_of(audit_db, where.floor)
    first = (await ruler.ask(RULE, unit=unit, content=body)).json()["data"]

    for number, action in ((1, "reviewer"), (2, "exclude")):
        await ruler.leader.decide(unit, number, action)
    before = (await kept(audit_db)).written()
    again = (await ruler.ask(RULE, unit=unit, content=body)).json()["data"]

    assert first == again == {"state": "disputed", "exceptionCount": 2}
    assert (await where.jia.who.unit(unit))["state"] == "finalized"
    assert (await kept(audit_db)).written() == before
    assert (await run_state(audit_db, running)).status == (
        "waiting_iaa_confirmation" if ends else "dry_run_in_progress"
    )


async def test_one_that_is_found_under_the_lock_is_the_first_one_too(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Nobody had ruled when this one was looked at, and before it got the task's lock the same
    ruling was stored and what it left was resolved."""
    where, ruler = await _open(client, account_db, slots=2)
    unit = where.floor.slots[0]
    body = await ruler.body(unit, NEITHER, reason="why")
    told: list[Any] = []

    async def meanwhile() -> None:
        told.append(await _send(ruler, unit, body))
        await ruler.leader.decide(unit, 1)
        told.append((await kept(account_db)).written())

    engine = app.state.engine.sync_engine
    second = await read_during(engine, "UPDATE task SET", _send(ruler, unit, body), meanwhile)

    first, written = told
    assert first == second == {"state": "disputed", "exceptionCount": 1}
    assert (await kept(account_db)).written() == written


# --- too late ------------------------------------------------------------------------------


async def test_somebody_can_arbitrate_by_now(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 確認時已經有能裁的仲裁者 (1), (2): one is put on the roster, or let in again."""
    where, ruler = await _open(client, account_db)
    [unit] = where.floor.slots
    body = await ruler.body(unit)

    await let_arbitrate(where.floor, where.arbiter.member)
    await _refused(ruler, account_db, unit, body, "LEADER_RULING_NOT_OPEN")
    assert (await where.floor.set_status(where.arbiter.member, "disabled")).status_code == 200
    assert await ruler.units() == [str(unit)]
    assert (await where.floor.set_status(where.arbiter.member, "active")).status_code == 200

    await _refused(ruler, account_db, unit, body, "LEADER_RULING_NOT_OPEN")
    # Whatever is wrong inside is not looked at any more.
    broken = arbitration_body([ruled(choice=None)])
    await _refused(ruler, account_db, unit, broken, "LEADER_RULING_NOT_OPEN")


async def test_what_came_first_is_what_is_told(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The same scenario (3), (4): ruled on, and reviewed again, come before the arbiter who is
    there by now."""
    db = account_db
    where, ruler = await _open(client, db, slots=3)
    ruled_on, settled, changed = where.floor.slots
    for unit in (settled, changed):
        await where.jia.sent(unit, {ONE: BYPASS})
    bodies = {unit: await ruler.body(unit) for unit in where.floor.slots}
    await add_membership(
        db, task_id=where.floor.ready.id, user_id=where.other.user_id, task_role="project_leader"
    )
    await db.commit()
    await Ruler(where.floor, where.other.browser).rule(ruled_on, A)
    await where.jia.sent(settled)
    await where.jia.sent(changed, {ONE: BYPASS | {"reason": "another"}})

    for arbiters in ((), (where.arbiter.member,)):
        await let_arbitrate(where.floor, *arbiters)
        for unit, code in (
            (ruled_on, "ARBITRATION_ALREADY_RULED"),
            (settled, "ARBITRATION_REVIEW_CHANGED"),
            (changed, "ARBITRATION_REVIEW_CHANGED"),
        ):
            await _refused(ruler, db, unit, bodies[unit], code)
