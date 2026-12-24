"""What the rest of the review work asks about a unit (annotation-review-assignment api-contract).

Every function takes the caller's session, only reads and never commits. None of them returns a
decision, a reason or a correction, or says that there is a draft.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import ReviewUnitRepository, ReviewUnitRow

__all__ = ["ReviewLock", "find_unit", "review_lock", "reviewed_by"]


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


async def reviewed_by(
    db: AsyncSession, assignment_ids: Collection[uuid.UUID]
) -> Mapping[uuid.UUID, uuid.UUID]:
    """Return the account that sent a review of each unit; the others are left out.

    The account and not the membership: somebody who was removed and joined again still counts as
    having reviewed it. Only for deciding what somebody may do; it must not go into a response.

    Raises:
        Exception: Whatever the read raises, unchanged.
    """
    return await ReviewUnitRepository(db).reviewed_by(assignment_ids)


async def review_lock(db: AsyncSession, assignment_id: uuid.UUID) -> ReviewLock:
    """Return what the annotator's side may know; both are ``False`` before a submission.

    Raises:
        Exception: Whatever the read raises, unchanged.
    """
    reviewed, finalized = await ReviewUnitRepository(db).progress(assignment_id)
    return ReviewLock(reviewed=reviewed, finalized=finalized)
