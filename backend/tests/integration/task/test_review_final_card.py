"""What is read back of a review that was sent: one's own while the unit is in dispute, and the
card of a settled one (spec review-result "曾經爭議的項目各有一條責任鏈"; review-workspace-access
"每一種情況只給列出的內容"; api-contract §getReviewWorkspaceUnit).
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationReviewUnit
from tests.support.annotation_writes import label, output
from tests.support.review_floor import Floor
from tests.support.review_sending import ONE, TEXT, TWO, Sender, desk, kept, sender
from tests.support.review_units import REVIEWED_AT, give_unit
from tests.support.review_workspace import Reviewer, rename

pytestmark = pytest.mark.integration

MADE_UP = {"text": "made up"}
NOTHING_LEFT = {"count": 0, "hasBlocked": False}


async def _named(
    client: httpx.AsyncClient, db: AsyncSession, **how: Any
) -> tuple[Floor, Sender, Reviewer, uuid.UUID]:
    """Return a floor with one unit of Rae's, whose annotator is Ann, and another reviewer."""
    floor, rae = await desk(client, db, **how)
    await rename(db, rae.who.member, "Rae")
    await rename(db, floor.annotators[0].member, "Ann")
    other = await sender(client, floor, floor.reviewers[1])
    return floor, rae, other.who, floor.slots[0]


def _own(kind: str, decision: str, reason: str, answer: dict[str, Any]) -> dict[str, Any]:
    kept = {name: answer[name] for name in ("value", "bypassed", "bypassReason")}
    return {"outputType": kind, "decision": decision, "reason": reason, **kept}


def _ending(told: dict[str, Any]) -> tuple[Any, ...]:
    """Return what the card says the unit ended with, and why."""
    card = told["finalCard"]
    return card["results"], card["basis"], card["leftOut"], card["undecidableWith"]


async def test_whoever_sent_a_review_reads_it_back_while_it_is_in_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The last one he sent, whole, with the mark to change it; nobody else learns of it."""
    floor, rae, other, unit = await _named(client, account_db, outputs=(ONE, TEXT))
    pending = await rae.who.unit(unit)
    await rae.sent(unit, {ONE: {"decision": "bypass", "reason": "CANARY-first"}})
    changed = {**label("negative"), "decision": "modify", "reason": "CANARY-reason"}

    await rae.sent(unit, {ONE: changed, TEXT: {"decision": "bypass", "reason": ""}})

    mine, his = await rae.who.unit(unit), await other.unit(unit)
    assert (pending["reviewRevision"], pending["review"]) == ("0", None)
    assert (mine["branch"], mine["reviewRevision"]) == ("own_dispute", "2")
    assert mine["review"] == {
        "outputs": [
            _own(ONE, "modify", "CANARY-reason", label("negative")),
            _own(TEXT, "bypass", "", output(TEXT, MADE_UP)),
        ]
    }
    assert mine["answer"]["outputs"][0]["value"] == label()["value"]
    assert (his["branch"], his["state"]) == ("not_assigned", "disputed")
    for told in (his, mine):
        assert (told["route"], told["finalCard"], told["draft"]) == (None, None, None)
    assert (his["review"], his["reviewRevision"]) == (None, None)
    assert "CANARY" not in str(his) and "negative" not in str(his)


async def test_whoever_left_still_reads_what_he_sent(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Off the roster by joining again: he may look at it and not change it (Q92)."""
    floor, rae, _, unit = await _named(client, account_db)
    await rae.sent(unit, {ONE: {**label("negative"), "decision": "modify", "reason": "mine"}})
    assert (await floor.remove(rae.who.member)).status_code == 204
    again = await floor.join(rae.who.user_id)
    back = Reviewer(floor, rae.who.browser, again, rae.who.user_id)

    told = await back.unit(unit)

    assert told["branch"] in ("not_assigned", "off_roster")
    assert told["review"] == {"outputs": [_own(ONE, "modify", "mine", label("negative"))]}
    assert (told["reviewRevision"], told["draft"], told["entities"]) == (None, None, [])


async def test_a_unit_that_was_accepted_at_once_went_the_direct_way(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The card has the answer and what is left, for whoever opens the unit."""
    _, rae, other, unit = await _named(client, account_db)
    await rae.sent(unit)

    for who in (rae.who, other):
        told = await who.unit(unit)
        assert (told["state"], told["branch"], told["route"]) == (
            "finalized",
            "finalized",
            "direct",
        )
        assert told["finalCard"]["conflicts"] == []
        assert told["finalCard"]["remaining"] == NOTHING_LEFT
        assert _ending(told) == ([label() | {"excluded": []}], [], [], [])
        assert (told["review"], told["reviewRevision"], told["draft"]) == (None, None, None)
        assert told["answer"]["outputs"][0]["value"] == label()["value"]


async def test_a_unit_whose_review_was_changed_tells_who_decided_what(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Only the output type that was in dispute has a row; without a reason or an Email."""
    db = account_db
    floor, rae, other, unit = await _named(client, db, outputs=(ONE, TWO))
    changed = {**label("negative"), "decision": "modify", "reason": "CANARY-reason"}
    await rae.sent(unit, {ONE: changed})
    await rae.sent(unit)
    now = await kept(db)
    submitted = next(each for each in now.events if each.action == "submitted")

    mine, his = await rae.who.unit(unit), await other.unit(unit)

    def at(moment: Any) -> str:
        return f"{moment.replace(tzinfo=None).isoformat(timespec='milliseconds')}Z"

    def step(role: str, name: str, moment: Any, decision: str | None) -> dict[str, Any]:
        named = {"role": role, "name": name, "deletedCode": None}
        return named | {"at": at(moment), "decision": decision, "isRuling": False}

    assert mine["route"] == his["route"] == "revised"
    assert mine["finalCard"]["conflicts"] == [
        {
            "outputType": ONE,
            "item": label()["value"],
            "steps": [
                step("annotator", "Ann", submitted.occurred_at, None),
                step("reviewer", "Rae", now.revisions[0].submitted_at, "modify"),
                step("reviewer", "Rae", now.revisions[1].submitted_at, "accept"),
            ],
        }
    ]
    assert mine["finalCard"]["remaining"] == NOTHING_LEFT
    assert _ending(mine)[1:] == ([], [], [])
    assert _ending(mine)[0] == [
        {name: value for name, value in each.items() if name != "answerMark"} | {"excluded": []}
        for each in mine["answer"]["outputs"]
    ]
    assert his["finalCard"] == mine["finalCard"]
    for told in (mine, his):
        text = str(told)
        for word in ("CANARY", "negative", "@example.com", str(floor.reviewers[0])):
            assert word not in text


async def test_what_only_he_added_is_not_said_to_another_reviewer(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 別的審核員看不到改過的值."""
    floor, rae, other, unit = await _named(client, account_db, outputs=(TWO,))
    one = output(TWO, {"paths": [["emotion"]]})
    assert (await floor.write(unit, one)).status_code == 200
    more = output(TWO, {"paths": [["emotion"], ["surprise"]]})
    await rae.sent(unit, {TWO: {**more, "decision": "modify", "reason": "CANARY-reason"}})
    await rae.sent(unit)

    mine, his = await rae.who.unit(unit), await other.unit(unit)

    [own], [others] = mine["finalCard"]["conflicts"], his["finalCard"]["conflicts"]
    assert own["item"] == {"paths": [["surprise"]]}
    assert others == own | {"item": None}
    assert "surprise" not in str(his) and "CANARY" not in str((mine, his))


async def test_what_is_left_is_counted_at_every_read(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """For whoever opens the card, and not only right after sending."""
    db = account_db
    floor, rae, other, unit = await _named(client, db, slots=3)
    _, second, blocked = floor.slots
    await rae.sent(unit)

    async def left(who: Reviewer) -> dict[str, Any]:
        found: dict[str, Any] = (await who.unit(unit))["finalCard"]["remaining"]
        return found

    assert await left(rae.who) == {"count": 2, "hasBlocked": False}
    await rae.who.owes(blocked)
    assert await left(rae.who) == {"count": 1, "hasBlocked": True}
    await give_unit(db, second, other.member)
    assert await left(rae.who) == {"count": 0, "hasBlocked": True}
    assert await left(other) == {"count": 1, "hasBlocked": False}


async def test_a_way_nobody_knows_is_not_named(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Settled neither by a review nor by a ruling: nothing is said of what it ended with."""
    _, rae, _, unit = await _named(client, account_db)
    await rae.sent(unit, {ONE: {"decision": "bypass"}})
    row = AnnotationReviewUnit
    await account_db.execute(
        update(row).where(row.assignment_id == unit).values(settled_at=REVIEWED_AT)
    )
    await account_db.commit()

    told = await rae.who.unit(unit)

    assert (told["branch"], told["route"], told["review"]) == ("finalized", None, None)
    assert _ending(told) == ([], [], [], [])
    [conflict] = told["finalCard"]["conflicts"]
    assert (conflict["item"], len(conflict["steps"])) == (None, 2)
