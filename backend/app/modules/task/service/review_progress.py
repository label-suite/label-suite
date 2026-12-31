"""What the reviews leave open of a run (annotation-review-assignment D5, D6).

``require_every_unit`` is the only place that says what is wrong with a run whose submissions and
units do not match. ``RecordedReviews`` is ``REVIEW_PROGRESS``: it counts the review units, by the
one expression that says what state a unit is in, and the items that were left to the project leader
by the votes. A unit with such an item is still in dispute, so the two are not to be added up.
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
from app.modules.task.repository.rulings import RulingCounts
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
        """Return how many units are pending and in dispute, and how many items the leader has.

        Pending are the units nobody has reviewed, whoever has them; the items are those that were
        left to the project leader and are not settled.

        Raises:
            LookupError: As ``require_every_unit`` raises it.
            Exception: Whatever the read raises, unchanged.
        """
        units = (await ReviewUnitRepository(db).state_counts([run_id]))[run_id]
        require_every_unit(units, submitted)
        # A run without a dispute has none, and most checks of a round are of such a run.
        left = await RulingCounts(db).open_exceptions([run_id]) if units.disputed else 0
        return ReviewCounts(pending_review=units.pending, disputed=units.disputed, exceptions=left)
