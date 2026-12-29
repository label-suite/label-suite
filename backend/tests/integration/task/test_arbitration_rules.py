"""Who may rule on a unit is said in one place (annotation-arbitration D1; spec review-arbitration
"只有不是當事人的仲裁者裁得了").

The left column, the list with its actions, what opens and what comes next are asked about the same
units, for every combination of what the rule rests on: the roster, who reviewed the unit, who
annotated it, who ruled on it, and whether the reviewer still has to annotate the item himself.
"""

import uuid
from dataclasses import dataclass
from itertools import product

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from tests.support.arbitration import annotated_by, arbitration_body, leave_ruled, ruled
from tests.support.history import add_person
from tests.support.review_floor import Floor, add_floor, put_on_roster
from tests.support.review_list import make_arbiter, whole_list
from tests.support.review_summary import NEXT, told
from tests.support.review_units import review_unit
from tests.support.review_workspace import ARBITRATION, UNIT, Reviewer, as_reviewer

pytestmark = pytest.mark.integration

HIM, OTHER = "he", "somebody else"
UNDECIDED = {
    "outputs": [
        {
            "output_key": "single_label",
            "decision": "bypass",
            "reason": "",
            "answer_changed": False,
            "answer": {
                "kind": "single_label",
                "value": {"paths": [["positive"]]},
                "bypassed": False,
                "bypass_reason": "",
            },
        }
    ]
}
"""A review that could not decide the label of ``add_floor``."""


@dataclass(frozen=True)
class Dispute:
    """How the reviewer is involved in one disputed unit.

    Attributes:
        reviewed: Whether his account sent the review of it.
        annotated: Whether his account annotated it.
        ruled: Who ruled on it.
        settled: Whether that settled it.
        owes: Whether he still has to annotate the item himself.
    """

    reviewed: bool
    annotated: bool
    ruled: str | None
    settled: bool
    owes: bool


DISPUTES = [
    Dispute(reviewed, annotated, ruled, settled, owes)
    for reviewed, annotated, (ruled, settled), owes in product(
        (False, True),
        (False, True),
        ((None, False), (HIM, False), (HIM, True), (OTHER, False), (OTHER, True)),
        (False, True),
    )
    # Nobody has the same item twice.
    if not (annotated and owes)
]


async def _disputes(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Floor, Reviewer]:
    """Return a run with one unit for each of ``DISPUTES``, and the reviewer they are about."""
    floor = await add_floor(
        client, db, reviewers=1, arbiters=2, pending=[0] * len(DISPUTES), slots=0, kind="dry_run"
    )
    other, he, arbiter = floor.reviewers
    who = await as_reviewer(client, floor, he)
    as_annotator = await add_person(db, floor.ready.id, "annotator", user_id=who.user_id)
    for slot, dispute in zip(floor.prepared, DISPUTES, strict=True):
        await review_unit(db, slot, he if dispute.reviewed else other, decided=UNDECIDED)
        if dispute.annotated:
            await annotated_by(db, slot, as_annotator.membership_id)
        if dispute.ruled is not None:
            by = he if dispute.ruled == HIM else arbiter
            await leave_ruled(db, slot, by, settled=dispute.settled)
        if dispute.owes:
            await who.owes(slot)
    return floor, who


def _expected(dispute: Dispute, *, on_roster: bool, arbiter: bool) -> tuple[bool, str]:
    """Return whether he has the unit and what opens, as the pages 04-01 and 04-02 have it."""
    qualified = on_roster and arbiter and not dispute.reviewed and not dispute.annotated
    ruled_by_him = dispute.ruled == HIM
    listed = dispute.reviewed or ruled_by_him or (qualified and not dispute.settled)
    if dispute.settled:
        return listed, "finalized"
    if qualified and dispute.ruled is None:
        return listed, "arbitration"
    if dispute.ruled is not None and (qualified or ruled_by_him):
        return listed, "ruled"
    if not on_roster:
        return listed, "off_roster"
    if dispute.reviewed:
        return listed, "own_dispute"
    return listed, "annotated" if arbiter and dispute.annotated else "not_assigned"


async def _on_roster(floor: Floor, member: uuid.UUID, *, on_roster: bool, arbiter: bool) -> None:
    """Take him off the roster, and put him on it again when he is to be there."""
    entry = TaskReviewerRosterMember
    await floor.db.execute(delete(entry).where(entry.reviewer_membership_id == member))
    if on_roster:
        await put_on_roster(floor, member)
        if arbiter:
            await make_arbiter(floor, member)
    await floor.db.commit()


async def test_every_place_says_the_same_of_who_may_rule(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一處說的資格都相同: the left column, the list, what opens and what comes next."""
    floor, who = await _disputes(client, account_db)

    for on_roster, arbiter in ((True, True), (True, False), (False, False)):
        await _on_roster(floor, who.member, on_roster=on_roster, arbiter=arbiter)
        rows = {row["unitId"]: row["action"] for row in await whole_list(who)}
        column = (await who.column(limit=100))["items"]

        assert [row["unitId"] for row in column] == list(rows)
        for slot, dispute in zip(floor.prepared, DISPUTES, strict=True):
            listed, branch = _expected(dispute, on_roster=on_roster, arbiter=arbiter)
            unit, opened = str(slot), await who.ask(UNIT, unit=slot)
            assert (unit in rows) is listed, dispute
            if listed:
                assert (rows[unit] == "arbitrate") is (branch == "arbitration"), dispute
            if dispute.owes:
                assert opened.json()["code"] == "REVIEW_OWN_ITEM_PENDING", dispute
            else:
                assert opened.json()["data"]["branch"] == branch, dispute
        await _what_he_can_act_on(who, on_roster=on_roster, arbiter=arbiter)


async def _sends(who: Reviewer, slot: uuid.UUID) -> bool:
    # With a reason nobody gave before, so it is never the same ruling again.
    body = arbitration_body([ruled(reason="anew")])
    return (await who.ask(ARBITRATION, unit=slot, content=body)).status_code == 200


async def test_a_ruling_is_taken_exactly_where_one_is_offered(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每一處說的資格都相同, the fifth place: sending one."""
    floor, who = await _disputes(client, account_db)

    for on_roster, arbiter in ((False, False), (True, False), (True, True)):
        await _on_roster(floor, who.member, on_roster=on_roster, arbiter=arbiter)
        for slot, dispute in zip(floor.prepared, DISPUTES, strict=True):
            branch = _expected(dispute, on_roster=on_roster, arbiter=arbiter)[1]
            offered = branch == "arbitration" and not dispute.owes
            assert await _sends(who, slot) is offered, (dispute, on_roster, arbiter)


async def _what_he_can_act_on(who: Reviewer, *, on_roster: bool, arbiter: bool) -> None:
    """Assert that he goes on with the first dispute he can rule on, and how many there are."""
    open_to_him = [
        (slot, dispute.owes)
        for slot, dispute in zip(who.floor.prepared, DISPUTES, strict=True)
        if _expected(dispute, on_roster=on_roster, arbiter=arbiter)[1] == "arbitration"
    ]
    free = [str(slot) for slot, owes in open_to_him if not owes]

    found = (await told(who, NEXT))["actionable"]

    assert (found["count"], found["hasBlocked"]) == (len(free), len(free) < len(open_to_him))
    assert (found["next"] and found["next"]["unitId"]) == (free[0] if free else None)


async def test_the_account_decides_and_not_the_membership(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 標記員不能仲裁自己標的單位, the platform's half: also when he annotated it under a
    membership he has no more."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=1, arbiters=1, pending=[0, 0], slots=0, kind="dry_run"
    )
    other, arbiter = floor.reviewers
    annotated, free = floor.prepared
    user = await floor.user_of(arbiter)
    former = (await add_person(db, floor.ready.id, "annotator", user_id=user)).membership_id
    await annotated_by(db, annotated, former)
    for slot in floor.prepared:
        await review_unit(db, slot, other, decided=UNDECIDED)
    assert (await floor.remove(former)).status_code == 204
    await floor.join(user, "annotator")
    who = await as_reviewer(client, floor, arbiter)

    assert [row["unitId"] for row in await whole_list(who)] == [str(free)]
    assert (await who.unit(annotated))["branch"] == "annotated"
    assert (await who.unit(free))["branch"] == "arbitration"
