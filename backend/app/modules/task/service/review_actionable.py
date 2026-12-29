"""What a reviewer can still review in a run and where he goes on (spec 04-01, clause 76).

The result of a review that was sent and the quick entry of the list say the same, because both come
from here. Which units count and in which order they come is said by ``ReviewerShareRepository``
alone.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository.reviewer_share import ReviewerShareRepository
from app.modules.task.review_branch import ReviewViewer
from app.modules.task.schemas.review_submission import ReviewActionableData, ReviewNextUnitData

__all__ = ["ReviewActionableReader"]


class ReviewActionableReader:
    """Reads only, in the caller's transaction.

    Args:
        db: The caller's session, in a ``read_snapshot``: how much is left and the next unit are
            two statements and have to agree.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._shares = ReviewerShareRepository(db)

    async def read(
        self, viewer: ReviewViewer, task_id: uuid.UUID, run_id: uuid.UUID
    ) -> ReviewActionableData:
        """Return how much the reviewer can review in the run and the first unit of it.

        Raises:
            Exception: Whatever a read raises, unchanged.
        """
        left = await self._shares.remaining(viewer, run_id)
        following = await self._shares.next_actionable(viewer, task_id, run_id)
        return ReviewActionableData(
            count=left.count,
            has_blocked=left.has_blocked,
            next=None
            if following is None
            else ReviewNextUnitData(
                unit_id=following.assignment_id,
                dataset_item_id=following.dataset_item_id,
                annotator_id=following.annotator_membership_id,
            ),
        )
