"""What the reviews leave open of a run (annotation-review-assignment D5, D6).

``RecordedReviews`` is ``REVIEW_PROGRESS``: it counts the review units, by the one expression that
says what state a unit is in. Exceptions stay zero until #1350 records them.
"""

import uuid

from sqlalchemy import ColumnElement
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import ReviewUnitRepository, ReviewUnitState, unit_state
from app.modules.task.run_progress import ReviewCounts

__all__ = ["RecordedReviews"]


class RecordedReviews:
    """The review source over the recorded units; a ``ReviewProgressReader``."""

    def unit_state(self, assignment_id: ColumnElement[uuid.UUID]) -> ColumnElement[ReviewUnitState]:
        """Return the state of the unit of a slot, for a statement about slots."""
        return unit_state(assignment_id)

    async def counts(
        self, db: AsyncSession, task_id: uuid.UUID, run_id: uuid.UUID, submitted: int
    ) -> ReviewCounts:
        """Return how many units are pending, whoever has them, and how many are in dispute.

        More units than ``submitted`` are normal: somebody submitted after that was counted.

        Raises:
            LookupError: There are fewer units than submissions. A submission without its unit
                would never be reviewed, and as "nothing pending" it would end the run.
            Exception: Whatever the read raises, unchanged.
        """
        units = await ReviewUnitRepository(db).state_counts(run_id)
        if units.pending + units.disputed + units.finalized < submitted:
            raise LookupError("a submitted slot has no review unit")
        return ReviewCounts(pending_review=units.pending, disputed=units.disputed, exceptions=0)
