"""What the history of a unit gives a project leader, and an annotator, around an exception (#1517).

Spec annotation-history "誰看得到什麼": the leader reads the record of an item of the dataset while
an exception of it is open, whoever left it, and nothing of it once there is none. Everything goes
through the real routes and the source of standings is the one every endpoint uses.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.history_types import HistoryContentRow, HistoryRow, HistoryTimedRow
from app.modules.task.service import REVIEW_STANDINGS, HistoryReader
from tests.support.annotation_list import exclude_slot
from tests.support.exceptions import Leader, another_leader, leader_of, leave_open
from tests.support.history import submit_slot
from tests.support.leak_scan import sent_statements
from tests.support.review_floor import Floor
from tests.support.review_sending import ONE, TWO
from tests.support.ruling import Court, court

pytestmark = pytest.mark.integration

BYPASS = {"decision": "bypass", "reason": "cannot tell"}
UNTIL_THEN = ["submitted", "bypassed", "bypassed", "adjudicated", "adjudicated"]


async def _two(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Leader]:
    """Return a run whose first unit has two exceptions."""
    where = await court(client, db, outputs=(ONE, TWO), **how)
    await where.jia.sent(where.floor.slots[0], dict.fromkeys((ONE, TWO), BYPASS))
    await leave_open(where, where.floor.slots[0], 0, 1)
    return where, leader_of(where.floor)


async def _reads(
    floor: Floor, user_id: uuid.UUID, unit: uuid.UUID, role: TaskRole
) -> tuple[HistoryRow, ...]:
    """Return the record of a unit, the oldest first."""
    reader = HistoryReader(floor.db)
    viewer = await reader.viewer(floor.ready.id, user_id, role)
    assert viewer is not None
    told = await reader.timeline(viewer, unit)
    await floor.db.commit()
    return told[::-1]


async def test_a_leader_reads_it_while_an_exception_is_open(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Everybody's actions with their reasons, his own resolution of the first item too; and nothing
    any more once the last one is resolved."""
    where, leader = await _two(client, account_db)
    unit, user = where.floor.slots[0], await leader.user_id()

    async def reads() -> list[HistoryRow]:
        return list(await _reads(where.floor, user, unit, "project_leader"))

    before = await reads()
    await leader.decide(unit, 1, "exclude", reason="why")
    between = await reads()
    await leader.decide(unit, 2)

    assert [each.action for each in before] == UNTIL_THEN
    assert [each.action for each in between] == [*UNTIL_THEN, "excluded"]
    last = between[-1]
    # What and why, but not how long anybody took: that is a reviewer's.
    assert isinstance(last, HistoryContentRow) and not isinstance(last, HistoryTimedRow)
    assert (last.reason, last.snapshot) == ("why", None)
    assert await reads() == []


async def test_only_an_exception_that_is_there_opens_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Not a dispute that waits for an arbiter, not one of an excluded slot, and not while he still
    has to annotate the item himself."""
    where, leader = await _two(client, account_db, slots=2)
    unit, other = where.floor.slots
    await where.jia.sent(other, {ONE: BYPASS})
    user = await leader.user_id()
    assert await _reads(where.floor, user, other, "project_leader") == ()

    owed = await leader.owes(unit)
    assert await _reads(where.floor, user, unit, "project_leader") == ()
    await submit_slot(account_db, owed)
    assert len(await _reads(where.floor, user, unit, "project_leader")) == len(UNTIL_THEN)
    await exclude_slot(account_db, unit)
    assert await _reads(where.floor, user, unit, "project_leader") == ()


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_the_annotator_reads_of_a_resolution_what_he_reads_of_a_ruling(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, kind: Any
) -> None:
    """Nothing in a dry run until the round is over; then, and in the official run, that something
    was done and neither what nor why."""
    where, leader = await _two(audit_client, audit_db, kind=kind)
    [unit] = where.floor.slots
    user = await where.floor.user_of(where.floor.annotators[0].member)

    async def reads() -> list[HistoryRow]:
        return list(await _reads(where.floor, user, unit, "annotator"))

    seen = [await reads()]
    await leader.decide(unit, 1, "exclude", reason="CANARY-why")
    seen.append(await reads())
    await leader.decide(unit, 2, reason="CANARY-why")
    seen.append(await reads())

    actions = [[each.action for each in one] for one in seen]
    if kind == "dry_run":
        assert actions[:2] == [["submitted"]] * 2
    else:
        assert actions[:2] == [UNTIL_THEN, [*UNTIL_THEN, "excluded"]]
    assert actions[2] == [*UNTIL_THEN, "excluded", "exception_resolved"]
    others = [each for one in seen for each in one if each.action != "submitted"]
    assert {type(each) for each in others} == {HistoryRow}
    assert "CANARY" not in repr(seen)


async def test_all_units_of_a_page_are_asked_for_at_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The number of statements does not grow with the units, and the standing is that of the units
    with an open exception alone."""
    where, leader = await _two(client, account_db, slots=4)
    units = where.floor.slots
    await where.jia.sent(units[1], {ONE: BYPASS})
    await leave_open(where, units[1], 0)
    await leader.decide(units[1], 1)
    await another_leader(where)
    reader = HistoryReader(account_db)
    viewer = await reader.viewer(where.floor.ready.id, await leader.user_id(), "project_leader")
    assert viewer is not None

    counts = []
    for some in (units[:1], units):
        with sent_statements(account_db.get_bind().engine) as sent:
            found = await REVIEW_STANDINGS.standings(account_db, viewer, some)
        counts.append(len(sent))

    # What was left to him, the roster, two accounts, each of the two arbiters, what is open.
    assert counts[0] == counts[1] == 6
    assert {unit for unit, each in found.items() if each.rules} == {units[0]}
    assert not any(e.reviews or e.arbitrates or e.arbitrated for e in found.values())
