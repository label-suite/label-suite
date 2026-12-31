"""What the rest of the review work asks about a unit (annotation-review-assignment api-contract).

Every function takes the caller's session and never commits; ``lock_unit`` and ``lock_for_review``
write the same value back, the others only read. None of them returns a decision, a reason or a
correction, or says that there is a draft.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.history_visibility import HistoryViewer, ReviewStanding
from app.modules.task.repository import ReviewUnitRepository, ReviewUnitRow
from app.modules.task.repository.arbitration_rules import history_standings, open_among
from app.modules.task.repository.exceptions import left_to_the_leader
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.service.ready_arbiters import ready_arbiters

__all__ = [
    "RecordedStandings",
    "ReviewLock",
    "find_unit",
    "lock_for_review",
    "lock_unit",
    "review_lock",
]


@dataclass(frozen=True, slots=True)
class ReviewLock:
    """All an annotator's side may know of the reviews of a unit.

    Not who reviewed it, how often, when or with what result (Hard Rule 6).

    Attributes:
        reviewed: Whether a review was sent.
        finalized: Whether the unit is settled.
    """

    reviewed: bool
    finalized: bool


async def find_unit(
    db: AsyncSession, task_id: uuid.UUID, assignment_id: uuid.UUID
) -> ReviewUnitRow | None:
    """Return a unit of the task, ``None`` before its slot was submitted.

    Whether it is somebody's is told by ``reviewer_membership_id``.

    Raises:
        Exception: Whatever the read raises, unchanged.
    """
    return await ReviewUnitRepository(db).find(task_id, assignment_id)


async def lock_unit(
    db: AsyncSession, task_id: uuid.UUID, assignment_id: uuid.UUID
) -> ReviewUnitRow | None:
    """Lock a unit of the task and return it as it is then, ``None`` without one.

    Whoever writes about a unit locks it first, and only then looks whose it is and whether it is
    pending. On its own, for saving a draft, it has to be the first statement of the transaction.
    Whoever did not lock the slot before must not add a row afterwards whose foreign key points at
    the slot, only one that points at the unit, or the two can wait for each other.

    Raises:
        Exception: Whatever the database raises, unchanged.
    """
    units = ReviewUnitRepository(db)
    if not await units.lock(task_id, assignment_id):
        return None
    return await units.find(task_id, assignment_id)


async def lock_for_review(
    db: AsyncSession, task_id: uuid.UUID, assignment_id: uuid.UUID
) -> ReviewUnitRow | None:
    """Lock a unit for sending a review of it, ``None`` when there is nothing to review.

    The only way to lock for a review (annotation-answer-lock D3); #1229 is the first to call it.
    It takes the slot and then the unit. The annotator locks the slot before he asks whether a
    review was sent, so of the two only the one who is first stands.

    - Call it after the task and the reviewer's own membership are locked (``lock_task``,
      ``lock_member``). ``lock_task`` is a write, which is what makes others wait on SQLite.
    - Read the answer under review only afterwards, in a statement of its own, and compare it with
      the version the reviewer saw (``review_revision``): the annotator may have changed it while
      this waited.
    - From here on lock neither the run, the task nor a membership, and do not call
      ``ReviewAssignment``: handing out holds the run while it waits for units.
    - ``lock_unit`` alone is for saving decisions, which does not decide what may be changed.

    Raises:
        Exception: Whatever the database raises, unchanged.
    """
    if not await ReviewUnitRepository(db).lock_slot(task_id, assignment_id):
        return None
    return await lock_unit(db, task_id, assignment_id)


async def review_lock(db: AsyncSession, assignment_id: uuid.UUID) -> ReviewLock:
    """Return what the annotator's side may know; both are ``False`` before a submission.

    Raises:
        Exception: Whatever the read raises, unchanged.
    """
    reviewed, finalized = await ReviewUnitRepository(db).progress(assignment_id)
    return ReviewLock(reviewed=reviewed, finalized=finalized)


class RecordedStandings:
    """Who reviews and arbitrates what, for the annotation history; a ``ReviewStandingSource``.

    ``reviews``: the unit is the viewer's, or his account reviewed it. ``arbitrates`` and
    ``arbitrated`` are those of ``arbitration_rules``. ``rules``: the viewer is a project leader and
    the unit waits for him: nobody can arbitrate it, or it has an exception nobody resolved yet.
    """

    async def standings(
        self, db: AsyncSession, viewer: HistoryViewer, assignment_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, ReviewStanding]:
        """Return the standing of a viewer on each unit.

        How many reads it takes does not depend on how many units are asked for.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        if viewer.role == "project_leader":
            left = await left_to_the_leader(db, viewer.task_id, assignment_ids)
            opened = await open_among(
                db, viewer.task_id, await ready_arbiters(db, viewer.task_id), assignment_ids
            )
            return {each: ReviewStanding(rules=True) for each in left | opened}
        if viewer.role != "reviewer":
            return {}
        own = await ReviewUnitRepository(db).reviewed_or_held(
            viewer.membership_id, viewer.user_id, assignment_ids
        )
        reviewer = await ReviewViewerRepository(db).viewer(
            viewer.task_id, viewer.user_id, viewer.membership_id
        )
        as_arbiter = await history_standings(db, reviewer, assignment_ids)
        return {
            assignment_id: ReviewStanding(assignment_id in own, arbitrates, arbitrated)
            for assignment_id, (arbitrates, arbitrated) in as_arbiter.items()
        }

    async def is_settled(
        self, db: AsyncSession, viewer: HistoryViewer, assignment_id: uuid.UUID
    ) -> bool:
        """Return whether a unit of the viewer's task is settled; only a reviewer is told.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        if viewer.role != "reviewer":
            return False
        unit = await find_unit(db, viewer.task_id, assignment_id)
        return unit is not None and unit.state == "finalized"
