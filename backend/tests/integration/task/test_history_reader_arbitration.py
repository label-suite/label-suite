"""What the history of a unit gives everybody once somebody really ruled on it (#1350).

Beside ``test_history_reader_arbiter.py``, which is told who arbitrates: here nobody is told
anything. The answers, the reviews and the rulings go through the real routes, and the source of
standings is the one every endpoint uses (annotation-history D1-D3, cells R1-R4, J1-J5, O1).
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.history_types import HistoryContentRow, HistoryRow, HistoryTimedRow
from app.modules.task.models import TaskReviewerRosterMember
from app.modules.task.service import REVIEW_STANDINGS, HistoryReader
from tests.factories.tasks import add_membership
from tests.support.annotation_writes import label
from tests.support.arbitration import ruled
from tests.support.history import add_slot_on
from tests.support.leak_scan import sent_statements
from tests.support.review_floor import Floor, put_on_roster
from tests.support.review_sending import ONE, sender
from tests.support.review_units import give_unit
from tests.support.review_workspace import as_reviewer
from tests.support.ruling import Court, court

pytestmark = pytest.mark.integration

ROW, CONTENT, TIMED = HistoryRow, HistoryContentRow, HistoryTimedRow
DISPUTE = {ONE: {**label("negative"), "decision": "modify", "reason": "one"}}

type Seen = dict[str, type[HistoryRow]]
"""How much somebody gets of each event, by whose unit it is on and what was done."""


def _all(how: type[HistoryRow], *names: str) -> Seen:
    return dict.fromkeys(names, how)


async def _reads(
    floor: Floor, member: uuid.UUID, units: Mapping[uuid.UUID, str], role: TaskRole = "reviewer"
) -> Seen:
    """Return what a member gets of the item: the same from each unit, but an annotator only from
    his own."""
    reader = HistoryReader(floor.db)
    viewer = await reader.viewer(floor.ready.id, await floor.user_of(member), role)
    assert viewer is not None
    told = [await reader.timeline(viewer, unit) for unit in units]
    await floor.db.commit()
    assert all(each == (() if role == "annotator" else told[0]) for each in told[1:])
    seen = {f"{units[row.assignment_id]} {row.action}": type(row) for row in told[0]}
    assert len(seen) == len(told[0])
    return seen


@dataclass(frozen=True)
class _Scene:
    """One item with a unit in dispute, ``his``, and one whose review accepted it, ``other``."""

    where: Court
    unit: uuid.UUID
    units: Mapping[uuid.UUID, str]
    people: Mapping[str, tuple[uuid.UUID, TaskRole]]

    async def everybody(self) -> dict[str, Seen]:
        """Return what each of them gets."""
        return {
            who: await _reads(self.where.floor, member, self.units, role)
            for who, (member, role) in self.people.items()
        }


async def _scene(client: httpx.AsyncClient, db: AsyncSession) -> _Scene:
    where = await court(client, db, reviewers=2, arbiters=3, annotators=2)
    floor, [unit] = where.floor, where.floor.slots
    first, second = floor.annotators
    reviewer, other_reviewer, owing, arbiter, other_arbiter = floor.reviewers
    also = await add_slot_on(db, unit, second.member)
    floor.holders[also] = second
    assert (await floor.write(also, action="draft")).is_success
    assert (await floor.write(also)).is_success
    await give_unit(db, also, other_reviewer)
    await (await sender(client, floor, other_reviewer)).sent(also)
    # Whoever annotated the unit is an arbiter as well.
    task_id, account = floor.ready.id, await floor.user_of(first.member)
    judge = await add_membership(db, task_id=task_id, user_id=account, task_role="reviewer")
    await put_on_roster(floor, judge.id, arbitrates=True)
    await where.jia.sent(unit, DISPUTE)
    await (await as_reviewer(client, floor, owing)).owes(unit)
    return _Scene(
        where,
        unit,
        {unit: "his", also: "other"},
        {
            "annotator": (first.member, "annotator"),
            "reviewer": (reviewer, "reviewer"),
            "arbiter": (arbiter, "reviewer"),
            "other arbiter": (other_arbiter, "reviewer"),
            "arbiter who annotated it": (judge.id, "reviewer"),
            "other reviewer": (other_reviewer, "reviewer"),
            "arbiter who owes his own": (owing, "reviewer"),
        },
    )


async def test_everybody_gets_what_he_may_from_real_rulings(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 真的資料重跑誰看得到什麼: in dispute, and once an arbiter settled it."""
    scene = await _scene(client, account_db)
    rows = _all(ROW, "his submitted", "his modified", "other submitted", "other accepted")
    of_other = ("other draft_saved", "other submitted", "other accepted")
    in_dispute = {
        "annotator": _all(CONTENT, "his submitted"),
        "reviewer": rows | _all(TIMED, "his submitted", "his modified"),
        "arbiter": rows | _all(TIMED, "his submitted", "his modified", "other submitted"),
        "arbiter who annotated it": rows,
        "other reviewer": rows | _all(TIMED, *of_other),
        "arbiter who owes his own": {},
    }
    in_dispute["other arbiter"] = in_dispute["arbiter"]

    assert await scene.everybody() == in_dispute

    await scene.where.settle(scene.unit)

    ruling = _all(ROW, "his adjudicated")
    of_unit = _all(TIMED, "his submitted", "his modified", "his adjudicated")
    assert await scene.everybody() == {
        "annotator": in_dispute["annotator"],
        "reviewer": rows | of_unit,
        "arbiter": rows | of_unit,
        "other arbiter": rows | ruling,
        "arbiter who annotated it": rows | ruling,
        "other reviewer": in_dispute["other reviewer"] | ruling,
        "arbiter who owes his own": {},
    }


async def test_a_unit_that_waits_for_the_leader_is_still_in_dispute(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 真的資料重跑誰看得到什麼, when nobody took a side: every arbiter reads it. Who
    ruled on it and arbitrates no more keeps it once it is settled, and not before."""
    scene = await _scene(client, account_db)
    await scene.where.settle(scene.unit, ruled(choice="neither"))

    seen = await scene.everybody()

    of_unit = _all(TIMED, "his submitted", "his modified", "his adjudicated")
    assert seen["arbiter"] == seen["other arbiter"]
    assert seen["arbiter"] == of_unit | {"other submitted": TIMED, "other accepted": ROW}

    roster = TaskReviewerRosterMember
    arbiter = scene.where.arbiter.member
    await account_db.execute(
        update(roster).where(roster.reviewer_membership_id == arbiter).values(can_arbitrate=False)
    )
    await account_db.commit()
    assert set((await scene.everybody())["arbiter"].values()) == {ROW}


async def test_whoever_ruled_keeps_the_unit_after_joining_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """仲裁者定稿後仍看得到自己仲裁過的單位: it goes by the account; the other arbiter has rows."""
    where = await court(client, account_db)
    floor, [unit] = where.floor, where.floor.slots
    await where.jia.sent(unit, DISPUTE)
    await where.settle(unit)
    account = await floor.user_of(where.arbiter.member)
    assert (await floor.remove(where.arbiter.member)).is_success

    again = await floor.join(account)

    assert set((await _reads(floor, again, {unit: "his"})).values()) == {TIMED}
    assert set((await _reads(floor, where.other.member, {unit: "his"})).values()) == {ROW}


async def test_all_units_of_a_page_are_asked_for_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The number of statements does not grow with the units, and only a reviewer has any."""
    where = await court(client, account_db, slots=5)
    floor = where.floor
    for unit in floor.slots:
        await where.jia.sent(unit, DISPUTE)
    await where.settle(floor.slots[0])
    account = await floor.user_of(where.arbiter.member)
    reader = HistoryReader(account_db)
    viewer = await reader.viewer(floor.ready.id, account, "reviewer")
    assert viewer is not None

    counts = []
    for some in (floor.slots[:1], floor.slots):
        with sent_statements(account_db.get_bind().engine) as sent:
            found = await REVIEW_STANDINGS.standings(account_db, viewer, some)
        counts.append(len(sent))

    assert counts[0] == counts[1]
    assert {unit for unit, each in found.items() if each.arbitrated} == {floor.slots[0]}
    assert {unit for unit, each in found.items() if each.arbitrates} == set(floor.slots[1:])
    assert not any(each.reviews or each.rules for each in found.values())
