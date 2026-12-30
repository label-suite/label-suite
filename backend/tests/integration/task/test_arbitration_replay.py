"""Sending the same ruling again, and coming second (annotation-arbitration D3, D4; spec
review-arbitration "重送得到同一個結果，晚到的不寫入").

A lost response and a second click are answered by what is stored. Two who are really there at the
same time are in ``test_arbitration_race.py``.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.service.arbitration import ArbitrationService
from tests.support.annotation_list import ok_data
from tests.support.annotation_writes import label
from tests.support.arbitration import arbitration_body, ruled
from tests.support.closing import assert_last_action_replays, run_state
from tests.support.exceptions import leader_of
from tests.support.lifecycle import closure, send_closure
from tests.support.review_sending import ONE, TWO, kept, running_of
from tests.support.review_workspace import ARBITRATION
from tests.support.ruling import Court, court
from tests.support.task_authz import assert_status

pytestmark = pytest.mark.integration

DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}


async def _send(where: Court, unit: uuid.UUID, body: dict[str, Any]) -> dict[str, Any]:
    return ok_data(await where.arbiter.ask(ARBITRATION, unit=unit, content=body))


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_the_ruling_that_ended_the_run_can_be_sent_again(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, kind: str
) -> None:
    """Scenario: 裁定重送不多寫, the ruling that ended the round, or came before the end."""
    where = await court(audit_client, audit_db, kind=kind)
    [unit], body = where.floor.slots, arbitration_body([ruled(reason="why")])
    await where.jia.sent(unit, DISPUTE)
    running = await running_of(audit_db, where.floor)

    first = await _send(where, unit, body)
    if kind == "official_run":
        leader, task_id = where.floor.ready.leader, where.floor.ready.id
        done = await send_closure(leader, task_id, closure("completed"))
        assert done.status_code == 201, done.text
    before = (await kept(audit_db)).written()

    async def again() -> dict[str, Any]:
        return await _send(where, unit, body)

    assert first["state"] == "finalized"
    assert await assert_last_action_replays(audit_db, running, again) == first
    assert (await kept(audit_db)).written() == before
    assert (await run_state(audit_db, running)).status == (
        "waiting_iaa_confirmation" if kind == "dry_run" else "completed"
    )


@pytest.mark.parametrize(("choice", "state"), [("reviewer", "finalized"), ("neither", "disputed")])
async def test_only_the_content_makes_it_the_same(
    client: httpx.AsyncClient, account_db: AsyncSession, choice: str, state: str
) -> None:
    """Scenario: 裁定重送不多寫: another time and another order are no other content."""
    where = await court(client, account_db, slots=2, outputs=(ONE, TWO))
    unit, _ = where.floor.slots
    await where.jia.sent(unit, DISPUTE | {TWO: {"decision": "bypass"}})
    one, two = ruled(ONE, choice=choice, reason="one"), ruled(TWO, choice="annotator")
    first = await _send(where, unit, arbitration_body([one, two]))
    before = (await kept(account_db)).written()

    for body in (
        arbitration_body([one, two]),
        arbitration_body([two, one], startedAt="2026-12-20T01:00:00.000Z", leadTimeMs=None),
    ):
        assert await _send(where, unit, body) == first

    assert first["state"] == state
    assert (await kept(account_db)).written() == before


@pytest.mark.parametrize("choice", ["reviewer", "neither"])
async def test_other_content_is_told_that_somebody_has_ruled(
    client: httpx.AsyncClient, account_db: AsyncSession, choice: str
) -> None:
    """Scenarios: 裁定重送不多寫, another reason; 別人先裁定就換成現在的樣子 (04-02-S474), the
    platform's part. Whatever is wrong inside is not told any more."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    mine = ruled(choice=choice, reason="mine")
    await where.settle(unit, mine)
    before = (await kept(account_db)).written()

    for by, item, revision in (
        (where.arbiter, mine | {"reason": "another"}, "1"),
        (where.arbiter, mine | {"choice": "annotator"}, "1"),
        (where.arbiter, mine, "2"),
        (where.other, mine, "1"),
        (where.other, mine | {"choice": None}, "1"),
        (where.other, mine, "0"),
    ):
        response = await where.rule(unit, item, by=by, revision=revision)
        assert_status(response, 409, "ARBITRATION_ALREADY_RULED")
        assert "mine" not in response.text

    assert (await kept(account_db)).written() == before


@pytest.mark.parametrize("settles", [False, True], ids=["still in dispute", "settled"])
async def test_a_review_that_changed_since_takes_no_ruling(
    client: httpx.AsyncClient, account_db: AsyncSession, settles: bool
) -> None:
    """Scenario: 審核剛改過就不送出裁定 (04-02-S475), the platform's part."""
    where = await court(client, account_db)
    [unit] = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    await where.jia.sent(unit, {} if settles else {ONE: {"decision": "bypass"}})
    before = (await kept(account_db)).written()

    for item in (ruled(), ruled(choice=None), ruled(item_key="CANARY")):
        response = await where.rule(unit, item, revision="1")
        assert_status(response, 409, "ARBITRATION_REVIEW_CHANGED")

    assert (await kept(account_db)).written() == before
    if not settles:
        assert (await where.settle(unit, revision="2"))["state"] == "finalized"
        assert (await kept(account_db)).votes[0].review_revision_id is not None


@pytest.mark.parametrize("ends", [False, True], ids=["the round goes on", "the round is over"])
async def test_a_ruling_is_the_same_after_what_it_left_was_resolved(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    ends: bool,
) -> None:
    """Scenario: 例外收尾之後重送裁定仍是第一次的結果, found before the lock; the unit is
    settled by now and the round may be over."""
    where = await court(audit_client, audit_db, slots=1 if ends else 2)
    unit = where.floor.slots[0]
    await where.jia.sent(unit, DISPUTE)
    body = arbitration_body([ruled(choice="neither", reason="why")])
    running = await running_of(audit_db, where.floor)
    first = await _send(where, unit, body)

    await leader_of(where.floor).decide(unit, 1, "reviewer")
    before = (await kept(audit_db)).written()
    again = await _send(where, unit, body)

    assert first["state"] == again["state"] == "disputed"
    assert (await where.jia.who.unit(unit))["state"] == "finalized"
    assert (await kept(audit_db)).written() == before
    assert (await run_state(audit_db, running)).status == (
        "waiting_iaa_confirmation" if ends else "dry_run_in_progress"
    )


async def test_a_ruling_that_is_found_under_the_lock_is_the_first_one_too(
    client: httpx.AsyncClient, account_db: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The same scenario, the other place: nobody had ruled when this one was looked at, and before
    it got the task's lock the same ruling was stored and what it left was resolved."""
    where = await court(client, account_db, slots=2)
    unit, _ = where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    body = arbitration_body([ruled(choice="neither", reason="why")])
    send, told = ArbitrationService._send, []

    async def later(self: ArbitrationService, *given: Any) -> Any:
        monkeypatch.setattr(ArbitrationService, "_send", send)
        told.append(await _send(where, unit, body))
        await leader_of(where.floor).decide(unit, 1)
        told.append((await kept(account_db)).written())
        return await send(self, *given)

    monkeypatch.setattr(ArbitrationService, "_send", later)
    second = await _send(where, unit, body)

    first, written = told
    assert first["state"] == second["state"] == "disputed"
    assert (await kept(account_db)).written() == written
