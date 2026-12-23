"""The one reader of how far a run is (system-design L2, L3).

The overview, the completion check and completing the task all count through
``RunProgressReader``. What the reviews have left open comes from ``REVIEW_PROGRESS``, the way
member management reads ``TASK_WORKLOAD``: the changes that record reviews (#1229) and settle
disputes (#781) replace that one object, and nothing that counts has to change.
"""

import uuid
from dataclasses import dataclass
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import CurrentCycle, RunProgressRepository
from app.modules.task.run_progress import ReviewCounts, RunProgress
from app.modules.task.statuses import TaskStatus
from app.modules.task.work_states import RunType

__all__ = [
    "REVIEW_PROGRESS",
    "ReviewProgressReader",
    "RunProgressReader",
    "RunningRun",
    "SubmittedAwaitReview",
    "running_run",
]


@dataclass(frozen=True, slots=True)
class RunningRun:
    """The run people are working on.

    Attributes:
        id: The run.
        kind: The stage it belongs to.
    """

    id: uuid.UUID
    kind: RunType


def running_run(status: TaskStatus, cycle: CurrentCycle | None) -> RunningRun | None:
    """Return the run in progress of a task in ``status``, ``None`` when nothing is.

    During the trial it is the latest round's dry run, during the official run that run.
    """
    if cycle is None:
        return None
    if status == "dry_run_in_progress" and cycle.latest_round is not None:
        return RunningRun(cycle.latest_round.run_id, "dry_run")
    if status == "official_run_in_progress" and cycle.official_run_id is not None:
        return RunningRun(cycle.official_run_id, "official_run")
    return None


class ReviewProgressReader(Protocol):
    """Where the review numbers of a run come from.

    An implementation only reads and only counts: submitted units that were not excluded, each
    once, no drafts, and never who or which. While a dispute is open, ``pending_review`` and
    ``disputed`` must not both be 0, or the run would end with it;
    ``tests/support/closing.py`` holds the check every implementation has to pass.
    """

    async def counts(
        self, db: AsyncSession, task_id: uuid.UUID, run_id: uuid.UUID, submitted: int
    ) -> ReviewCounts:
        """Return what the reviews of the run have left open.

        Args:
            db: The caller's session; only read.
            task_id: The task.
            run_id: The run.
            submitted: How many of its slots were submitted and not excluded, as just counted.

        Raises:
            Exception: Whatever a read raises, unchanged; never answered with zeros.
        """
        ...


class SubmittedAwaitReview:
    """The review source while no review can be recorded: every submitted unit awaits one."""

    async def counts(
        self, db: AsyncSession, task_id: uuid.UUID, run_id: uuid.UUID, submitted: int
    ) -> ReviewCounts:
        """Return every submitted unit as pending, without a query."""
        return ReviewCounts(pending_review=submitted, disputed=0, exceptions=0)


REVIEW_PROGRESS: ReviewProgressReader = SubmittedAwaitReview()
"""The review source every count of a run uses."""


class RunProgressReader:
    """Counts what is left of one run; only reads.

    Args:
        db: The caller's session.
        reviews: Where the review numbers come from; ``REVIEW_PROGRESS`` when omitted.
    """

    def __init__(self, db: AsyncSession, *, reviews: ReviewProgressReader | None = None) -> None:
        self._db = db
        self._reviews = reviews or REVIEW_PROGRESS
        self._slots = RunProgressRepository(db)

    async def read(self, task_id: uuid.UUID, run_id: uuid.UUID | None) -> RunProgress | None:
        """Return the run's numbers, the slots counted before the reviews.

        Submitting takes no lock on the task, so a slot may be submitted between the two
        reads. Counted in this order it is still "not submitted", and the run stays open; the
        other way round it would be neither awaiting review nor unsubmitted, and a round would
        end too early.

        Args:
            task_id: The task.
            run_id: The run; ``None`` when nothing is running.

        Returns:
            The numbers, or ``None`` without a run or when the run has no slot: unknown, which
            is not zero.

        Raises:
            Exception: Whatever a read raises, unchanged.
        """
        if run_id is None:
            return None
        slots = await self._slots.slot_counts(task_id, run_id)
        if slots is None:
            return None
        left = await self._reviews.counts(self._db, task_id, run_id, slots.submitted)
        return RunProgress(
            unassigned=slots.unassigned,
            unsubmitted=slots.unsubmitted,
            submitted=slots.submitted,
            pending_review=left.pending_review,
            disputed=left.disputed,
            exceptions=left.exceptions,
        )
