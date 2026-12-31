"""On which units a project leader rules is the other side of who may arbitrate (leader-rulings D2).

Covers "每個單位恰好一條通道" of the spec leader-rulings: for every roster and every pair of parties
a unit in dispute has either an arbiter who can rule on it or is open to the project leader. The
arbiters are asked with their own rule, ``can_rule``, one by one; nothing here counts them the way
``open_to_leader`` does.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import product

import httpx
import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.task.models import (
    AnnotationReviewUnit,
    TaskMembership,
    TaskReviewerRosterMember,
)
from app.modules.task.repository.arbitration_rules import can_rule, open_among
from app.modules.task.repository.leader_rulings import LeaderRulingRepository
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.service.ready_arbiters import ready_arbiters
from tests.support.annotation_list import exclude_slot
from tests.support.arbitration import annotated_by, leave_ruled
from tests.support.history import Person, add_person
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import review_unit

pytestmark = pytest.mark.integration

OUTSIDER = None
"""Somebody who is never an arbiter."""
STANDINGS = ("arbiter", "reviewer", "off_roster", "disabled", "removed", "no_account")
"""What somebody is to the task: as an arbiter only the first can be used."""


@dataclass(frozen=True)
class Somebody:
    """An account that may arbitrate, with the memberships it had before and has now.

    Attributes:
        before: The removed membership as a reviewer.
        now: The one that came after it.
        annotates: The one as an annotator.
    """

    before: Person
    now: Person
    annotates: Person


async def _somebody(db: AsyncSession, task_id: uuid.UUID) -> Somebody:
    """Return somebody who joined, was removed, and joined again."""
    before = await add_person(db, task_id, "reviewer")
    member = TaskMembership
    await db.execute(
        update(member).where(member.id == before.membership_id).values(membership_status="removed")
    )
    await db.commit()
    now = await add_person(db, task_id, "reviewer", user_id=before.user_id)
    annotates = await add_person(db, task_id, "annotator", user_id=before.user_id)
    return Somebody(before, now, annotates)


async def _stands(floor: Floor, people: Sequence[Somebody], standings: Sequence[str]) -> None:
    """Make each of them what ``standings`` says; commit."""
    db, roster, member = floor.db, TaskReviewerRosterMember, TaskMembership
    await db.execute(delete(roster).where(roster.task_id == floor.ready.id))
    for place, (who, standing) in enumerate(zip(people, standings, strict=True)):
        if standing != "off_roster":
            db.add(
                TaskReviewerRosterMember(
                    task_id=floor.ready.id,
                    reviewer_membership_id=who.now.membership_id,
                    can_arbitrate=standing != "reviewer",
                    sort_order=place,
                )
            )
        kept = {"disabled": "disabled", "removed": "removed"}.get(standing, "active")
        await db.execute(
            update(member).where(member.id == who.now.membership_id).values(membership_status=kept)
        )
        await db.execute(
            update(User)
            .where(User.id == who.now.user_id)
            .values(is_active=standing != "no_account")
        )
    await db.commit()


async def _ruled_by_arbiters(floor: Floor, people: Sequence[Somebody]) -> set[uuid.UUID]:
    """Return the units one of them can rule on, each asked by himself; an account has to work."""
    db, unit, found = floor.db, AnnotationReviewUnit, set()
    for who in people:
        if not await db.scalar(select(User.is_active).where(User.id == who.now.user_id)):
            continue
        viewer = await ReviewViewerRepository(db).viewer(
            floor.ready.id, who.now.user_id, who.now.membership_id
        )
        found |= set(
            await db.scalars(
                select(unit.assignment_id).where(unit.run_id == floor.work.run_id, can_rule(viewer))
            )
        )
    return found


async def _open_units(floor: Floor) -> set[uuid.UUID]:
    """Return the units that are open to the project leader; the four ways to ask agree."""
    db, run_id = floor.db, floor.work.run_id
    arbiters = await ready_arbiters(db, floor.ready.id)
    asked = LeaderRulingRepository(db)
    page = [each.assignment_id for each in await asked.page(run_id, arbiters, 100, 0)]
    totals = await asked.totals(run_id, arbiters)
    among = await open_among(db, floor.ready.id, arbiters, floor.prepared)
    alone = set()
    for slot in floor.prepared[:3]:
        alone |= await open_among(db, floor.ready.id, arbiters, [slot])
    assert among == set(page)
    assert totals.units == len(page) == len(among)
    assert alone == among & set(floor.prepared[:3])
    return set(page)


async def _floor(client: httpx.AsyncClient, db: AsyncSession, units: int) -> Floor:
    return await add_floor(client, db, reviewers=1, pending=[0] * units, slots=0, kind="dry_run")


async def test_every_unit_in_dispute_has_exactly_one_way(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每個單位恰好一條通道, with zero to three who can be used, of three people."""
    db = account_db
    parties = [pair for pair in product((0, 1, 2, OUTSIDER), repeat=2)]
    floor = await _floor(client, db, len(parties))
    people = [await _somebody(db, floor.ready.id) for _ in range(3)]
    for slot, (annotator, reviewer) in zip(floor.prepared, parties, strict=True):
        if annotator is not None:
            await annotated_by(db, slot, people[annotator].annotates.membership_id)
        # Whoever reviewed it did so before he left and came back.
        by = floor.reviewers[0] if reviewer is None else people[reviewer].before.membership_id
        await review_unit(db, slot, by)
    everything = set(floor.prepared)

    seen = set()
    for standings in product(STANDINGS, repeat=3):
        await _stands(floor, people, standings)

        by_arbiters, by_leader = await _ruled_by_arbiters(floor, people), await _open_units(floor)

        assert by_arbiters | by_leader == everything, standings
        assert not by_arbiters & by_leader, standings
        # As the page 03-03 has it, worked out from the parties alone.
        can = {place for place, each in enumerate(standings) if each == "arbiter"}
        assert by_leader == {
            slot for slot, pair in zip(floor.prepared, parties, strict=True) if can <= set(pair)
        }, standings
        seen.add(len(by_leader))
    assert min(seen) == 0
    assert max(seen) == len(everything)


async def test_a_fourth_arbiter_and_who_reviewed_twice(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """More than two are not looked at one by one, and nothing more is read of them."""
    db = account_db
    floor = await _floor(client, db, 1)
    people = [await _somebody(db, floor.ready.id) for _ in range(4)]
    await annotated_by(db, floor.prepared[0], people[0].annotates.membership_id)
    await review_unit(db, floor.prepared[0], people[1].before.membership_id, times=2)

    found = []
    for count in range(5):
        standings = ["arbiter"] * count + ["reviewer"] * (4 - count)
        await _stands(floor, people, standings)
        arbiters = await ready_arbiters(db, floor.ready.id)
        assert (arbiters.count, len(arbiters.viewers)) == (count, count if count < 3 else 0)
        found.append((arbiters.leader_rules_as, len(await _open_units(floor))))

    assert found == [
        ("leader_no_arbiter", 1),
        *[("leader_arbiters_involved", 1)] * 2,
        *[(None, 0)] * 2,
    ]


async def test_only_a_unit_in_dispute_that_nobody_ruled_on_has_a_way(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 每個單位恰好一條通道, 其他單位兩種都不成立; excluded ones are not listed."""
    db = account_db
    floor = await _floor(client, db, 6)
    pending, finalized, undecided, settled, excluded, waiting = floor.prepared
    arbiter = await _somebody(db, floor.ready.id)
    del pending
    await review_unit(db, finalized, floor.reviewers[0], settled=True)
    for slot in (undecided, settled, excluded, waiting):
        await review_unit(db, slot, floor.reviewers[0])
    await leave_ruled(db, undecided, floor.reviewers[0])
    await leave_ruled(db, settled, floor.reviewers[0], settled=True)
    await exclude_slot(db, excluded)

    await _stands(floor, [arbiter], ["off_roster"])
    assert await _open_units(floor) == {waiting}

    await _stands(floor, [arbiter], ["arbiter"])
    assert await _open_units(floor) == set()
    assert await _ruled_by_arbiters(floor, [arbiter]) >= {waiting}
