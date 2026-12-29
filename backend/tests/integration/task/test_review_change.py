"""Changing one's own review (spec review-submission "改自己的審核走同一條路";
annotation-review-submission system-design §改自己的審核).
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from tests.support.annotation_writes import label, output
from tests.support.arbitration import ruled
from tests.support.review_floor import Floor
from tests.support.review_sending import ONE, TWO, Sender, desk, kept
from tests.support.review_workspace import Reviewer
from tests.support.ruling import court
from tests.support.task_authz import assert_status
from tests.support.task_members import overview

pytestmark = pytest.mark.integration

FEWER = output(TWO, {"paths": [["emotion"]]})
TWO_ITEMS = {
    ONE: {**label("negative"), "decision": "modify", "reason": "one"},
    TWO: {**FEWER, "decision": "modify", "reason": "two"},
}
ONE_ITEM = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}


async def _counted(floor: Floor, jia: Sender) -> tuple[Any, int]:
    """Return the reviewer's load and how many units of his left column are done."""
    rows = (await overview(floor.ready.leader, floor.ready.id))["members"]["items"]
    [load] = [each["reviewLoad"] for each in rows if each["id"] == str(jia.who.member)]
    return load, (await jia.who.frame())["submittedCount"]


async def test_a_change_can_leave_it_in_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 改判仍是爭議: the state and the number go by the last one, and he did one unit."""
    floor, jia = await desk(client, account_db, outputs=(ONE, TWO), slots=2)
    unit, _ = floor.slots
    first = await jia.sent(unit, TWO_ITEMS)
    counted = await _counted(floor, jia)
    before = await kept(account_db)

    second = await jia.sent(unit, ONE_ITEM)

    now = await kept(account_db)
    [stored] = [each for each in now.units if each.assignment_id == unit]
    assert (first["state"], second["state"]) == ("disputed", "disputed")
    assert [(each.version, each.dispute_count) for each in now.revisions] == [(1, 2), (2, 1)]
    assert now.revisions[0].decision_payload == before.revisions[0].decision_payload
    assert (stored.review_version, stored.settled_at) == (2, None)
    assert stored.reviewed_at == now.revisions[1].submitted_at > now.revisions[0].submitted_at
    assert counted == ({"assigned": 2, "pending": 1, "completed": 1}, 1)
    assert await _counted(floor, jia) == counted


async def test_accepting_everything_after_all_settles_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 改判之後定稿; what he sent first and its events stay."""
    floor, jia = await desk(client, account_db, outputs=(ONE, TWO))
    [unit] = floor.slots
    await jia.sent(unit, TWO_ITEMS)
    before = await kept(account_db)

    data = await jia.sent(unit)

    now = await kept(account_db)
    [stored] = now.units
    assert data["state"] == "finalized"
    assert [(each.version, each.dispute_count) for each in now.revisions] == [(1, 2), (2, 0)]
    assert stored.settled_at == stored.reviewed_at == now.revisions[1].submitted_at
    earlier = len(before.events)
    assert [each.id for each in now.events[:earlier]] == [each.id for each in before.events]
    assert [each.action for each in now.events[earlier:]] == ["accepted", "accepted"]
    assert_status(await jia.send(unit, ONE_ITEM), 409, "REVIEW_UNIT_NOT_REVIEWABLE")


async def test_a_change_is_checked_from_the_beginning(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    await jia.sent(unit, ONE_ITEM)
    before = (await kept(account_db)).written()

    response = await jia.send(unit, {ONE: {"decision": "modify", "reason": "CANARY"}})

    body = assert_status(response, 400, "REVIEW_INVALID")
    assert [each["code"] for each in body["errors"]] == ["answer_unchanged"]
    assert (await kept(account_db)).written() == before


async def test_a_request_from_before_the_last_change_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """An old window neither overwrites a change nor brings back what was changed."""
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    first = await jia.body(unit, ONE_ITEM)
    await jia.sent(unit, ONE_ITEM)
    old = await jia.body(unit, {ONE: {"decision": "bypass", "reason": "from an old window"}})
    await jia.sent(unit, {ONE: {**label("neutral"), "decision": "modify", "reason": "two"}})
    before = (await kept(account_db)).written()

    for body in (old, first):
        assert_status(await jia.send_body(unit, body), 409, "REVIEW_SUBMISSION_CONFLICT")

    assert (await kept(account_db)).written() == before


@pytest.mark.parametrize("choice", ["reviewer", "neither"], ids=["settled", "in dispute"])
async def test_nobody_changes_a_review_that_was_ruled_on(
    client: httpx.AsyncClient, account_db: AsyncSession, choice: str
) -> None:
    """Scenario: 有票之後改判被拒絕 (04-02-S365): with what the page sends and from an old window;
    what he sent last is still no change."""
    where = await court(client, account_db)
    [unit], jia = where.floor.slots, where.jia
    same = await jia.body(unit, ONE_ITEM)
    await jia.sent(unit, ONE_ITEM)
    other = await jia.body(unit, {ONE: {"decision": "bypass", "reason": "CANARY"}})
    await where.settle(unit, ruled(choice=choice))
    before = (await kept(account_db)).written()

    for body in (other, other | {"reviewRevision": "0"}, await jia.body(unit)):
        response = await jia.send_body(unit, body)
        assert_status(response, 409, "REVIEW_UNIT_NOT_REVIEWABLE")
        assert "CANARY" not in response.text
    again = await jia.send_body(unit, same)

    assert again.status_code == 200, again.text
    assert again.json()["data"]["state"] == ("finalized" if choice == "reviewer" else "disputed")
    assert (await kept(account_db)).written() == before


async def _leaves_the_roster(db: AsyncSession, floor: Floor, jia: Sender) -> Sender:
    member = TaskReviewerRosterMember.reviewer_membership_id
    await db.execute(delete(TaskReviewerRosterMember).where(member == jia.who.member))
    await db.commit()
    return jia


async def _joins_again(_db: AsyncSession, floor: Floor, jia: Sender) -> Sender:
    assert (await floor.remove(jia.who.member)).status_code == 204
    member: uuid.UUID = await floor.join(jia.who.user_id)
    return Sender(Reviewer(floor, jia.who.browser, member, jia.who.user_id), jia.seen)


@pytest.mark.parametrize("away", [_leaves_the_roster, _joins_again], ids=["off", "again"])
async def test_whoever_left_cannot_change_his_review(
    client: httpx.AsyncClient, account_db: AsyncSession, away: Any
) -> None:
    """Off the roster, or with a new membership the unit is not of (Q92), not even the same."""
    floor, jia = await desk(client, account_db)
    [unit] = floor.slots
    same = await jia.body(unit, ONE_ITEM)
    await jia.sent(unit, ONE_ITEM)
    jia = await away(account_db, floor, jia)
    before = (await kept(account_db)).written()

    for body in (await jia.body(unit), same):
        assert_status(await jia.send_body(unit, body), 409, "REVIEW_UNIT_NOT_REVIEWABLE")

    assert (await kept(account_db)).written() == before
