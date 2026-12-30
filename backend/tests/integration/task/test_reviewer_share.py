"""Which review units are a reviewer's, in the left column and on the list (annotation-review-unit;
system-design §左欄有哪些).

Assigned to him, reviewed by his account, open to his arbitration; those he ruled on are in
``test_arbitration_rules.py``. The page, a position, the counts and the number per item all come
from one condition, so every test asks for all of them together.
"""

import uuid
from dataclasses import dataclass

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import AnnotationReviewUnit, TaskAnnotationAssignment
from app.modules.task.repository.reviewer_share import ReviewerShareRepository, ShareCounts
from app.modules.task.service.review_viewer import ReviewViewer, ReviewViewerReader
from tests.support.annotation_list import exclude_slot
from tests.support.history import Person, add_person, add_slot_on, membership_status, submit_slot
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit, review_unit

pytestmark = pytest.mark.integration

JIA, YI, ARBITER = range(3)


@dataclass(frozen=True)
class _Share:
    """Everything one reviewer is told of his units in a run."""

    units: list[uuid.UUID]
    counts: ShareCounts


async def _viewer(db: AsyncSession, floor: Floor, member: uuid.UUID) -> ReviewViewer:
    user = await floor.user_of(member)
    found = await ReviewViewerReader(db).viewer(floor.ready.id, user, member)
    await db.commit()
    return found


async def _share(db: AsyncSession, floor: Floor, member: uuid.UUID) -> _Share:
    """Read the whole share and hold the page, the positions and the counts against each other."""
    viewer = await _viewer(db, floor, member)
    shares, task_id, run_id = ReviewerShareRepository(db), floor.ready.id, floor.work.run_id
    rows = await shares.page(viewer, task_id, run_id, 100, 0)
    units = [row.assignment_id for row in rows]
    counts = await shares.counts(viewer, run_id)
    places = [await shares.position_of(viewer, run_id, unit) for unit in units]
    items = {row.dataset_item_id for row in rows}
    per_item = await shares.units_per_item(viewer, run_id, items | {uuid.uuid4()})
    pages = [
        await shares.page(viewer, task_id, run_id, 2, at) for at in range(0, len(units) + 2, 2)
    ]
    await db.commit()
    assert counts.units == len(units) == len(set(units))
    assert places == list(range(1, len(units) + 1))
    assert per_item == {item: sum(row.dataset_item_id == item for row in rows) for item in items}
    assert [row for page in pages for row in page] == rows
    assert rows == sorted(rows, key=lambda row: (row.list_position, row.slot_no))
    return _Share(units, counts)


async def test_only_his_own_units_are_listed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 只列他的單位."""
    db = account_db
    floor = await add_floor(
        client, db, reviewers=2, arbiters=1, pending=[JIA, YI, None, YI, JIA, YI], slots=0
    )
    jia, yi, arbiter = floor.reviewers
    mine, theirs, nobodys, disputed, before, settled = floor.prepared
    await review_unit(db, disputed, yi)
    await review_unit(db, settled, yi, settled=True)
    await review_unit(db, before, jia)
    user = await floor.user_of(jia)
    await floor.remove(jia)
    # What was pending went to somebody else; what he reviewed stays his account's.
    again = await floor.join(user)
    await give_unit(db, mine, again)
    await give_unit(db, theirs, yi)
    await give_unit(db, nobodys, None)

    assert await _share(db, floor, again) == _Share([mine, before], ShareCounts(2, 1))
    assert await _share(db, floor, yi) == _Share([theirs, disputed, settled], ShareCounts(3, 2))
    assert await _share(db, floor, arbiter) == _Share([disputed, before], ShareCounts(2, 0))


async def test_an_arbiter_has_his_own_units_among_those_he_can_rule_on(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """In list order and each once, also those his account reviewed and may not arbitrate."""
    db = account_db
    floor = await add_floor(client, db, reviewers=1, arbiters=1, pending=[0, 1, 0, 1, 0], slots=0)
    jia, arbiter = floor.reviewers
    first, own, second, reviewed, pending = floor.prepared
    for unit, who in ((first, jia), (second, jia), (reviewed, arbiter)):
        await review_unit(db, unit, who)

    assert await _share(db, floor, arbiter) == _Share(
        [first, own, second, reviewed], ShareCounts(4, 1)
    )
    assert (await _share(db, floor, jia)).units == [first, second, pending]


async def test_off_the_roster_nothing_can_be_arbitrated(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor = await add_floor(client, db, reviewers=1, arbiters=1, pending=[0, 1], slots=0)
    jia, arbiter = floor.reviewers
    disputed, sent = floor.prepared
    await review_unit(db, disputed, jia)
    await review_unit(db, sent, arbiter, settled=True)
    user = await floor.user_of(arbiter)
    person = Person(user, "", arbiter, "reviewer")
    await membership_status(db, person, "removed")
    again = (await add_person(db, floor.ready.id, "reviewer", "again", user_id=user)).membership_id

    assert await _share(db, floor, again) == _Share([sent], ShareCounts(1, 1))


async def test_an_excluded_slot_and_another_run_are_not_in_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    db = account_db
    floor = await add_floor(client, db, reviewers=1, pending=[0, 0, 0], slots=0)
    [jia] = floor.reviewers
    await exclude_slot(db, floor.prepared[1])
    viewer = await _viewer(db, floor, jia)
    shares = ReviewerShareRepository(db)
    task_id, elsewhere = floor.ready.id, uuid.uuid4()

    assert (await _share(db, floor, jia)).units == [floor.prepared[0], floor.prepared[2]]
    run_id = floor.work.run_id
    assert await shares.position_of(viewer, run_id, floor.prepared[1]) is None
    assert await shares.position_of(viewer, run_id, elsewhere) is None
    assert await shares.position_of(viewer, elsewhere, floor.prepared[0]) is None
    assert await shares.counts(viewer, elsewhere) == ShareCounts(0, 0)
    assert await shares.page(viewer, task_id, elsewhere, 20, 0) == []
    assert await shares.page(viewer, task_id, run_id, 20, 2) == []
    assert await shares.first_open(viewer, task_id, elsewhere, None) is None


# --- 第一個能開的 -----------------------------------------------------------------------


async def test_the_first_unit_that_can_be_opened(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Those whose item he still has to annotate are passed over; they stay in the counts."""
    db = account_db
    floor = await add_floor(client, db, reviewers=1, pending=[0, 0, 0], slots=0)
    [jia] = floor.reviewers
    first, second, third = floor.prepared
    other = await add_slot_on(db, second, floor.annotators[0].member)
    await submit_slot(db, other)
    await give_unit(db, other, jia)
    user = await floor.user_of(jia)
    own = await add_person(db, floor.ready.id, "annotator", user_id=user)
    owed = await add_slot_on(db, first, own.membership_id)
    viewer, shares = await _viewer(db, floor, jia), ReviewerShareRepository(db)

    async def first_open(item: uuid.UUID | None = None) -> uuid.UUID | None:
        found = await shares.first_open(viewer, floor.ready.id, floor.work.run_id, item)
        await db.commit()
        return found

    assert await first_open() == second
    assert (await _share(db, floor, jia)).units == [first, second, other, third]
    assert await first_open(await floor.item_of(third)) == third
    assert await first_open(await floor.item_of(second)) == second
    assert await first_open(uuid.uuid4()) is None

    for slot in (second, third):
        await add_slot_on(db, slot, own.membership_id)
    assert await first_open() is None
    await submit_slot(db, owed)
    assert await first_open() == first


async def test_every_unit_of_a_run_is_one_that_was_submitted(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The counts do not look for the record, because a unit begins with the submission."""
    floor = await add_floor(client, account_db, reviewers=1, pending=[0], slots=1)
    [jia] = floor.reviewers
    await floor.submit(0)
    unit = await account_db.get_one(AnnotationReviewUnit, floor.slots[0])
    slot = await account_db.get_one(TaskAnnotationAssignment, floor.slots[0])

    assert unit.dataset_item_id == slot.dataset_item_id
    assert (await _share(account_db, floor, jia)).counts == ShareCounts(2, 0)
