"""What the reviews leave open of a run (annotation-review-assignment D5, D6).

``require_every_unit`` is the only place that says what is wrong with a run whose submissions and
units do not match. ``RecordedReviews`` is ``REVIEW_PROGRESS``: it counts the review units, by the
one expression that says what state a unit is in. Exceptions stay zero until #1350 records them.
"""

import uuid

from sqlalchemy import ColumnElement
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import (
    ReviewUnitRepository,
    ReviewUnitState,
    UnitStateCounts,
    unit_state,
)
from app.modules.task.run_progress import ReviewCounts

__all__ = ["RecordedReviews", "require_every_unit"]


def require_every_unit(units: UnitStateCounts, submitted: int) -> None:
    """Raise unless every submission of a run has its review unit.

    More units than ``submitted`` are normal: somebody submitted after that was counted.

    Args:
        units: The units of the run.
        submitted: How many of its slots were submitted and not excluded, counted before them.

    Raises:
        LookupError: There are fewer. A submission without its unit would never be reviewed, and
            as "nothing pending" it would end the run.
    """
    if units.total < submitted:
        raise LookupError("a submitted slot has no review unit")


class RecordedReviews:
    """The review source over the recorded units; a ``ReviewProgressReader``."""

    def unit_state(self, assignment_id: ColumnElement[uuid.UUID]) -> ColumnElement[ReviewUnitState]:
        """Return the state of the unit of a slot, for a statement about slots."""
        return unit_state(assignment_id)

    async def counts(
        self, db: AsyncSession, task_id: uuid.UUID, run_id: uuid.UUID, submitted: int
    ) -> ReviewCounts:
        """Return how many units are pending, whoever has them, and how many are in dispute.

        Raises:
            LookupError: As ``require_every_unit`` raises it.
            Exception: Whatever the read raises, unchanged.
        """
        units = (await ReviewUnitRepository(db).state_counts([run_id]))[run_id]
        require_every_unit(units, submitted)
        return ReviewCounts(pending_review=units.pending, disputed=units.disputed, exceptions=0)
