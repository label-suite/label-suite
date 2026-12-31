"""What the history of a unit gives a project leader and the others around his ruling (#1259).

Spec annotation-history "誰看得到什麼": he reads the record of an item of the dataset while a unit
of it waits for his ruling or for the pool, and nothing of it afterwards. That he reads what was
submitted at all while he has to decide is in ``test_history_reader_leader.py``. Everything goes
through the real routes and the source of standings every endpoint uses.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.history_types import HistoryContentRow, HistoryRow, HistoryTimedRow
from app.modules.task.service import HistoryReader
from tests.support.annotation_list import exclude_slot
from tests.support.history import submit_slot
from tests.support.leader_rulings import Ruler, let_arbitrate, ruler_of
from tests.support.review_floor import Floor
from tests.support.review_sending import ONE, TWO
from tests.support.ruling import Court, court

pytestmark = pytest.mark.integration

BYPASS = {"decision": "bypass", "reason": "cannot tell"}
BEFORE = ["submitted", "bypassed", "bypassed"]
RULED = [*BEFORE, "adjudicated", "adjudicated"]


async def _open(client: httpx.AsyncClient, db: AsyncSession, **how: Any) -> tuple[Court, Ruler]:
    """Return a run whose units have two items nobody can arbitrate, and its leader."""
    where = await court(client, db, outputs=(ONE, TWO), **how)
    for unit in where.floor.slots:
        await where.jia.sent(unit, dict.fromkeys((ONE, TWO), BYPASS))
    await let_arbitrate(where.floor)
    return where, ruler_of(where.floor)


async def _reads(
    floor: Floor, user_id: uuid.UUID, unit: uuid.UUID, role: TaskRole = "project_leader"
) -> tuple[HistoryRow, ...]:
    """Return the record of a unit, the oldest first."""
    reader = HistoryReader(floor.db)
    viewer = await reader.viewer(floor.ready.id, user_id, role)
    assert viewer is not None
    told = await reader.timeline(viewer, unit)
    await floor.db.commit()
    return told[::-1]


async def test_he_reads_it_until_nothing_waits_for_him(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Before his ruling, while something of it waits in the pool, and not when it is settled."""
    where, ruler = await _open(client, account_db)
    [unit], user = where.floor.slots, await ruler.leader.user_id()

    waiting = await _reads(where.floor, user, unit)
    await ruler.rule(unit, "annotator", "neither", reason="why")
    ruled = await _reads(where.floor, user, unit)
    await ruler.leader.decide(unit, 2)

    assert [each.action for each in waiting] == BEFORE
    assert [each.action for each in ruled] == RULED
    for each in ruled[-2:]:
        assert isinstance(each, HistoryContentRow) and not isinstance(each, HistoryTimedRow)
        assert (each.actor.acting_as, each.reason) == ("project_leader", "why")
    assert await _reads(where.floor, user, unit) == ()


async def test_a_ruling_that_settles_it_closes_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    where, ruler = await _open(client, account_db)
    [unit], user = where.floor.slots, await ruler.leader.user_id()
    assert len(await _reads(where.floor, user, unit)) == len(BEFORE)

    await ruler.rule(unit)

    assert await _reads(where.floor, user, unit) == ()


async def test_only_a_unit_that_is_open_to_him_opens_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Not one an arbiter can rule on, not one of an excluded slot, and not while he still has to
    annotate the item himself."""
    where, ruler = await _open(client, account_db, slots=2)
    unit, excluded = where.floor.slots
    user = await ruler.leader.user_id()
    assert len(await _reads(where.floor, user, unit)) == len(BEFORE)

    await let_arbitrate(where.floor, where.arbiter.member)
    assert await _reads(where.floor, user, unit) == ()
    await let_arbitrate(where.floor)
    owed = await ruler.leader.owes(unit)
    assert await _reads(where.floor, user, unit) == ()
    await submit_slot(account_db, owed)
    assert len(await _reads(where.floor, user, unit)) == len(BEFORE)
    await exclude_slot(account_db, excluded)
    assert await _reads(where.floor, user, excluded) == ()


@pytest.mark.parametrize("kind", ["dry_run", "official_run"])
async def test_the_others_read_of_it_what_they_read_of_an_arbiters(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, kind: Any
) -> None:
    """The annotator nothing in a dry run until the round is over, and then that somebody ruled; a
    reviewer who had no part that somebody did; the one who reviewed it what and why."""
    where, ruler = await _open(audit_client, audit_db, kind=kind)
    floor, [unit] = where.floor, where.floor.slots
    annotator = await floor.user_of(floor.annotators[0].member)
    before = await _reads(floor, annotator, unit, "annotator")

    await ruler.rule(unit, "annotator", "neither", reason="CANARY-why")
    running = await _reads(floor, annotator, unit, "annotator")
    await ruler.leader.decide(unit, 2)
    over = await _reads(floor, annotator, unit, "annotator")
    outsider = await _reads(floor, where.arbiter.user_id, unit, "reviewer")
    reviewer = await _reads(floor, where.jia.who.user_id, unit, "reviewer")

    if kind == "dry_run":
        assert before == running
        assert [each.action for each in running] == ["submitted"]
    else:
        assert [each.action for each in running] == RULED
    for told in (over, outsider):
        by_leader = [each for each in told if each.actor.acting_as == "project_leader"]
        assert [each.action for each in by_leader] == [
            *("adjudicated", "adjudicated", "exception_resolved")
        ]
        assert {type(each) for each in by_leader} == {HistoryRow}
        assert "CANARY-why" not in repr(told)
    assert "CANARY-why" in repr(reviewer)
