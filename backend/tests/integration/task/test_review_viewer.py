"""Who a reviewer is in a task and what he still has to annotate (annotation-review-unit D2, D6).

``ReviewViewerReader`` finds what the branch of a unit depends on. That somebody owes his own
annotation of an item is the same question the history asks (``UnitRow.open_work``), so both are
asked about the same slots here and have to agree.
"""

import uuid
from collections.abc import Sequence

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskAnnotationAssignment, TaskReviewerRosterMember
from app.modules.task.repository.history import HistoryRepository
from app.modules.task.service.review_facts import find_unit
from app.modules.task.service.review_viewer import ReviewViewer, ReviewViewerReader
from tests.support.annotation_list import exclude_slot
from tests.support.history import (
    HistoryScene,
    Person,
    add_person,
    add_scene,
    add_slot_on,
    add_two_rounds,
    membership_status,
    submit_slot,
)
from tests.support.review_units import give_unit, review_unit

pytestmark = pytest.mark.integration


async def _enrol(db: AsyncSession, scene: HistoryScene, *people: Person, arbiters: int = 0) -> None:
    """Put these people on the roster in order; the last ``arbiters`` of them arbitrate."""
    db.add_all(
        TaskReviewerRosterMember(
            task_id=scene.task_id,
            reviewer_membership_id=person.membership_id,
            can_arbitrate=place >= len(people) - arbiters,
            sort_order=place,
        )
        for place, person in enumerate(people)
    )
    await db.commit()


async def _viewer(db: AsyncSession, scene: HistoryScene, person: Person) -> ReviewViewer:
    found = await ReviewViewerReader(db).viewer(scene.task_id, person.user_id, person.membership_id)
    await db.commit()
    return found


async def _branch(db: AsyncSession, scene: HistoryScene, person: Person, slot: uuid.UUID) -> str:
    viewer = await _viewer(db, scene, person)
    unit = await find_unit(db, scene.task_id, slot)
    found = await ReviewViewerReader(db).branch(viewer, unit)
    await db.commit()
    return found


# --- 在不在名冊、是不是仲裁者 -----------------------------------------------------------


async def test_the_roster_says_who_reviews_and_who_arbitrates(account_db: AsyncSession) -> None:
    db, scene = account_db, await add_scene(account_db)
    outside = await add_person(db, scene.task_id, "reviewer")
    await _enrol(db, scene, scene.reviewer, scene.arbiter, arbiters=1)

    told = [await _viewer(db, scene, each) for each in (scene.reviewer, scene.arbiter, outside)]

    assert [(each.on_roster, each.can_arbitrate) for each in told] == [
        (True, False),
        (True, True),
        (False, False),
    ]
    assert told[0].membership_ids == {scene.reviewer.membership_id}
    assert (told[0].user_id, told[0].membership_id) == (
        scene.reviewer.user_id,
        scene.reviewer.membership_id,
    )


async def test_whoever_joined_again_is_one_account_with_two_memberships(
    account_db: AsyncSession,
) -> None:
    """The former one counts for what he reviewed, and only the present one for the roster."""
    db, scene = account_db, await add_scene(account_db)
    before = scene.reviewer
    await _enrol(db, scene, before)
    await membership_status(db, before, "removed")
    again = await add_person(db, scene.task_id, "reviewer", user_id=before.user_id)
    as_annotator = await add_person(db, scene.task_id, "annotator", user_id=before.user_id)

    viewer = await _viewer(db, scene, again)

    assert viewer.membership_ids == {before.membership_id, again.membership_id}
    assert viewer.annotator_membership_ids == {as_annotator.membership_id}
    assert not viewer.on_roster


# --- 落在哪一個分支 ---------------------------------------------------------------------


async def test_the_branch_of_every_kind_of_unit(account_db: AsyncSession) -> None:
    """The facts are read, and ``review_branch`` decides."""
    db, scene = account_db, await add_scene(account_db)
    mine, theirs = scene.reviewer, scene.arbiter
    outside = await add_person(db, scene.task_id, "reviewer")
    await _enrol(db, scene, mine, theirs, arbiters=1)
    slot = scene.slots[0]

    assert await _branch(db, scene, mine, slot) == "empty"
    await submit_slot(db, slot, status="saved")
    assert await _branch(db, scene, mine, slot) == "empty"

    slot = scene.slots[1]
    await submit_slot(db, slot)
    assert await _branch(db, scene, mine, slot) == "not_assigned"
    await give_unit(db, slot, mine.membership_id)
    assert await _branch(db, scene, mine, slot) == "reviewable"
    assert await _branch(db, scene, theirs, slot) == "not_assigned"
    assert await _branch(db, scene, outside, slot) == "off_roster"
    await review_unit(db, slot, mine.membership_id)
    assert await _branch(db, scene, mine, slot) == "own_dispute"
    assert await _branch(db, scene, theirs, slot) == "arbitration"
    assert await _branch(db, scene, outside, slot) == "off_roster"
    await review_unit(db, await _another(db, scene), mine.membership_id, settled=True)
    assert await _branch(db, scene, outside, await _another(db, scene, new=False)) == "finalized"


async def _another(db: AsyncSession, scene: HistoryScene, *, new: bool = True) -> uuid.UUID:
    """Submit a third slot of the item, or return the one that was."""
    if not new:
        rows = await HistoryRepository(db).units_of_items(scene.task_id, [scene.slots[0]])
        [slot] = [row.assignment_id for row in rows if row.assignment_id not in scene.slots]
        return slot
    slot = await add_slot_on(db, scene.slots[0], scene.annotators[0].membership_id)
    await submit_slot(db, slot)
    return slot


async def test_a_reviewer_who_joined_again_neither_reviews_nor_arbitrates_his_old_unit(
    account_db: AsyncSession,
) -> None:
    db, scene = account_db, await add_scene(account_db)
    before, slot = scene.reviewer, scene.slots[0]
    await submit_slot(db, slot)
    await review_unit(db, slot, before.membership_id)
    await membership_status(db, before, "removed")
    again = await add_person(db, scene.task_id, "reviewer", user_id=before.user_id)
    await _enrol(db, scene, again, arbiters=1)

    assert await _branch(db, scene, again, slot) == "not_assigned"


# --- 自己還沒送出的那幾筆 ---------------------------------------------------------------


async def _owed(
    db: AsyncSession, run_id: uuid.UUID, user: uuid.UUID, items: Sequence[uuid.UUID]
) -> frozenset[uuid.UUID]:
    found = await ReviewViewerReader(db).own_open_items(run_id, user, items)
    await db.commit()
    return found


async def _item(db: AsyncSession, slot: uuid.UUID) -> uuid.UUID:
    item = (await db.get_one(TaskAnnotationAssignment, slot)).dataset_item_id
    await db.commit()
    return item


async def _by_history(db: AsyncSession, scene: HistoryScene, user: uuid.UUID) -> bool:
    """Whether the history says that the account still has to annotate the scene's item."""
    rows = await HistoryRepository(db).units_of_items(scene.task_id, [scene.slots[0]])
    await db.commit()
    return any(row.open_work and row.assignee_user_id == user for row in rows)


@pytest.mark.parametrize(
    ("done", "owes"),
    [(None, True), ("saved", True), ("submitted", False), ("excluded", False), ("gone", False)],
)
async def test_what_counts_as_still_to_be_annotated(
    account_db: AsyncSession, done: str | None, owes: bool
) -> None:
    """沒動過、只存草稿、已送出、被排除、已經交給別人; the history says the same."""
    db, scene = account_db, await add_scene(account_db)
    user, item = scene.reviewer.user_id, await _item(account_db, scene.slots[0])
    assert await _owed(db, scene.run_id, user, [item]) == frozenset()
    own = await add_person(db, scene.task_id, "annotator", user_id=user)
    slot = await add_slot_on(db, scene.slots[0], own.membership_id)

    if done == "excluded":
        await exclude_slot(db, slot)
    elif done == "gone":
        await db.execute(
            update(TaskAnnotationAssignment)
            .where(TaskAnnotationAssignment.id == slot)
            .values(assignee_membership_id=scene.annotators[0].membership_id)
        )
        await db.commit()
    elif done is not None:
        await submit_slot(db, slot, status=done)

    assert await _owed(db, scene.run_id, user, [item]) == (frozenset([item]) if owes else set())
    assert await _by_history(db, scene, user) is owes


async def test_the_other_run_the_other_items_and_nobody_do_not_count(
    account_db: AsyncSession,
) -> None:
    db = account_db
    first, second = await add_two_rounds(db)
    user = first.reviewer.user_id
    own = await add_person(db, first.task_id, "annotator", user_id=user)
    await add_slot_on(db, second.slots[0], own.membership_id)
    item = await _item(db, first.slots[0])

    assert await _owed(db, first.run_id, user, [item]) == frozenset()
    assert not await _by_history(db, first, user)
    assert await _owed(db, second.run_id, user, [uuid.uuid4(), item]) == {item}
    assert await _owed(db, second.run_id, user, [uuid.uuid4()]) == frozenset()
    assert await _owed(db, second.run_id, user, []) == frozenset()
