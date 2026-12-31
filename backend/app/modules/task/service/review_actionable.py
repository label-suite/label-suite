"""What a reviewer can still act on in a run and where he goes on (spec 04-01, clause 76).

The result of a review or a ruling that was sent and the quick entry of the list say the same,
because all of them come from here. Which units count and in which order they come is said by
``ReviewerShareRepository`` alone.
"""

import logging
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import read_snapshot
from app.modules.task.repository.reviewer_share import ReviewerShareRepository
from app.modules.task.review_branch import ReviewViewer
from app.modules.task.schemas.review_submission import ReviewActionableData, ReviewNextUnitData
from app.modules.task.service.review_events import AllReviewed, after_all_reviewed

__all__ = ["ReviewActionableReader"]

_log = logging.getLogger(__name__)


class ReviewActionableReader:
    """Reads only.

    Args:
        db: The caller's session.
        all_reviewed: What is told, at least once, that nothing waits for a reviewer any more.
    """

    def __init__(self, db: AsyncSession, *, all_reviewed: AllReviewed = after_all_reviewed) -> None:
        self._db = db
        self._shares = ReviewerShareRepository(db)
        self._all_reviewed = all_reviewed

    async def after_sending(
        self, viewer: ReviewViewer, task_id: uuid.UUID, run_id: uuid.UUID
    ) -> ReviewActionableData:
        """Return where the reviewer goes on after what he sent was committed.

        It opens a snapshot of its own, so the session has no transaction. When nothing is left,
        that is told; what he sent is stored whatever becomes of telling it.

        Raises:
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            left = await self.read(viewer, task_id, run_id)
        if left.count == 0 and not left.has_blocked:
            try:
                await self._all_reviewed(task_id, run_id, viewer.membership_id)
            except Exception:
                _log.exception(
                    "telling that everything is reviewed failed: task=%s run=%s", task_id, run_id
                )
        return left

    async def read(
        self, viewer: ReviewViewer, task_id: uuid.UUID, run_id: uuid.UUID
    ) -> ReviewActionableData:
        """Return how much the reviewer can act on in the run and the first unit of it.

        The caller is in a ``read_snapshot``: they are several statements and have to agree.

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
