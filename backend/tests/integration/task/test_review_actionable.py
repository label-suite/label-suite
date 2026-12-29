"""Which units a reviewer can still review, and which one he goes on with (spec review-submission
"下一個可處理的單位與剩餘量是同一個判斷"; annotation-review-submission system-design §送出之後).
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskReviewerRosterMember
from app.modules.task.repository.reviewer_share import Remaining, ReviewerShareRepository
from app.modules.task.service.review_viewer import ReviewViewerReader
from tests.support.annotation_list import exclude_slot
from tests.support.history import add_person, add_slot_on, submit_slot
from tests.support.publications import end_round
from tests.support.review_floor import Floor, add_floor
from tests.support.review_units import give_unit, review_unit
from tests.support.trial_rounds import add_trial_round

pytestmark = pytest.mark.integration

JIA, ARBITER = 0, 1


async def _told(
    db: AsyncSession, floor: Floor, member: uuid.UUID, run_id: uuid.UUID | None = None
) -> tuple[Remaining, uuid.UUID | None]:
    """Return what is left for a reviewer and his next unit; the two have to agree."""
    run_id = run_id or floor.work.run_id
    user = await floor.user_of(member)
    viewer = await ReviewViewerReader(db).viewer(floor.ready.id, user, member)
    shares = ReviewerShareRepository(db)
    remaining = await shares.remaining(viewer, run_id)
    following = await shares.next_actionable(viewer, floor.ready.id, run_id)
    await db.commit()
    assert (following is None) is (remaining.count == 0)
    return remaining, None if following is None else following.assignment_id


async def _owe(db: AsyncSession, floor: Floor, member: uuid.UUID, slot: uuid.UUID) -> uuid.UUID:
    """Give a reviewer a slot of the same item to annotate himself."""
    user = await floor.user_of(member)
    own = await add_person(db, floor.ready.id, "annotator", user_id=user)
    return await add_slot_on(db, slot, own.membership_id)


async def _three(db: AsyncSession, floor: Floor) -> None:
    """Leave the three of them as they are."""


async def _none(db: AsyncSession, floor: Floor) -> None:
    for slot in floor.prepared:
        await give_unit(db, slot, floor.reviewers[ARBITER])


async def _own_open(db: AsyncSession, floor: Floor) -> None:
    jia = floor.reviewers[JIA]
    first, *others = floor.prepared
    await _owe(db, floor, jia, first)
    for slot in others:
        await give_unit(db, slot, None)


async def _disputed(db: AsyncSession, floor: Floor) -> None:
    """Leave only disputes: his own, and somebody else's he could arbitrate."""
    jia, arbiter = floor.reviewers
    first, second, third = floor.prepared
    await review_unit(db, first, arbiter)
    await review_unit(db, second, jia)
    await review_unit(db, third, jia, settled=True)


async def _excluded(db: AsyncSession, floor: Floor) -> None:
    for slot in floor.prepared:
        await exclude_slot(db, slot)


Prepare = Callable[[AsyncSession, Floor], Awaitable[None]]
PREPARED: Mapping[str, tuple[Prepare, int, Remaining]] = {
    "three to review": (_three, JIA, Remaining(3, has_blocked=False)),
    "none at all": (_none, JIA, Remaining(0, has_blocked=False)),
    "only one he has to annotate first": (_own_open, JIA, Remaining(0, has_blocked=True)),
    "only disputes, to an arbiter": (_disputed, ARBITER, Remaining(0, has_blocked=False)),
    "only excluded ones": (_excluded, JIA, Remaining(0, has_blocked=False)),
}


@pytest.mark.parametrize("case", PREPARED)
async def test_what_is_left_and_where_to_go_on_agree(
    client: httpx.AsyncClient, account_db: AsyncSession, case: str
) -> None:
    """[04-02-S185] 剩餘量與前進目標一致, but for the units of another round."""
    prepare, place, left = PREPARED[case]
    floor = await add_floor(client, account_db, reviewers=1, arbiters=1, pending=[JIA] * 3, slots=0)
    await prepare(account_db, floor)

    remaining, following = await _told(account_db, floor, floor.reviewers[place])

    assert remaining == left
    assert following == (floor.prepared[0] if left.count else None)


async def test_the_units_of_another_round_do_not_count(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 剩餘量與前進目標一致, the last of the six; nor do those of the other stage."""
    db = account_db
    floor = await add_floor(client, db, kind="dry_run", reviewers=1, pending=[JIA, JIA], slots=0)
    [jia] = floor.reviewers
    await end_round(db, floor.ready.id)
    later = await add_trial_round(db, floor.ready.id)

    assert (await _told(db, floor, jia))[0].count == 2
    assert await _told(db, floor, jia, later.run_id) == (Remaining(0, has_blocked=False), None)


async def test_the_first_one_he_does_not_have_to_annotate_comes_next(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """The order is that of the list, whoever's the units before it are."""
    db = account_db
    floor = await add_floor(client, db, reviewers=2, pending=[1, 0, 0, None, 0], slots=0)
    jia, _ = floor.reviewers
    _, blocked, second, _, third = floor.prepared
    own = await _owe(db, floor, jia, blocked)

    assert await _told(db, floor, jia) == (Remaining(2, has_blocked=True), second)
    await submit_slot(db, own)
    assert await _told(db, floor, jia) == (Remaining(3, has_blocked=False), blocked)
    await review_unit(db, blocked, jia)
    await review_unit(db, second, jia, settled=True)
    assert await _told(db, floor, jia) == (Remaining(1, has_blocked=False), third)


async def test_off_the_roster_nothing_is_left_to_do(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Units that are still his cannot be reviewed, so none is offered."""
    db = account_db
    floor = await add_floor(client, db, reviewers=2, pending=[0, 0], slots=0)
    jia, _ = floor.reviewers
    await _owe(db, floor, jia, floor.prepared[0])
    await db.execute(
        delete(TaskReviewerRosterMember).where(
            TaskReviewerRosterMember.reviewer_membership_id == jia
        )
    )
    await db.commit()

    assert await _told(db, floor, jia) == (Remaining(0, has_blocked=False), None)
