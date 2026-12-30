"""Where member management reads a task's work numbers (task-members-settings design D8).

The member list's open annotations and review load, the review assignment counts and the
numbers in the disable and remove confirmations all read ``TASK_WORKLOAD``, so they come
from one derivation. The shipped source is ``RecordedWorkload`` (submission-tables design
D7): open annotations are read from the annotation work tables, the review numbers and the
reviews nobody has from the review units, the items in dispute from the last reviews and the
items left to the project leader from the votes, one statement each.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import (
    AnnotationWorkRepository,
    ReviewLoad,
    ReviewUnitRepository,
)
from app.modules.task.repository.review_revisions import ReviewRevisionRepository
from app.modules.task.repository.rulings import RulingCounts

__all__ = ["TASK_WORKLOAD", "OpenWork", "RecordedWorkload", "ReviewPools", "TaskWorkloadReader"]


@dataclass(frozen=True)
class OpenWork:
    """One member's work in a task.

    Attributes:
        open_annotations: Assigned annotation items not yet submitted.
        pending_reviews: Assigned reviews not yet done.
        completed_reviews: Reviews done; with ``pending_reviews`` the assigned load.
    """

    open_annotations: int
    pending_reviews: int
    completed_reviews: int


@dataclass(frozen=True)
class ReviewPools:
    """A task's reviews that no reviewer holds.

    Attributes:
        unassigned_reviews: Reviews waiting for a reviewer.
        disputes_pending: Items in dispute in units nobody has ruled on.
        exceptions_pending: Items that were left to the project leader and not settled yet.
    """

    unassigned_reviews: int
    disputes_pending: int
    exceptions_pending: int


@runtime_checkable
class TaskWorkloadReader(Protocol):
    """Reads a task's work numbers; only reads over the session it is given."""

    async def open_work(
        self, db: AsyncSession, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, OpenWork]:
        """Return each membership's work in the task; every id given is in the result."""
        ...

    async def review_pools(self, db: AsyncSession, task_id: uuid.UUID) -> ReviewPools:
        """Return the task's reviews that no reviewer holds."""
        ...


class RecordedWorkload:
    """The workload source over the recorded annotation work and reviews; only reads.

    A membership's open annotations are its slots in a cycle that is not closed that have
    no submitted record and were not excluded. Its reviews are those of the cycle the task
    points at, every round since it was last a draft, so they are still there once the task is
    completed.
    """

    async def open_work(
        self, db: AsyncSession, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, OpenWork]:
        """Return each membership's work in the task; no ids read nothing.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        counts = await AnnotationWorkRepository(db).open_annotation_counts(task_id, membership_ids)
        if not counts:
            return {}
        loads = await ReviewUnitRepository(db).loads(task_id, counts)
        none = ReviewLoad(pending=0, completed=0)
        return {
            membership_id: OpenWork(
                open_annotations=count,
                pending_reviews=loads.get(membership_id, none).pending,
                completed_reviews=loads.get(membership_id, none).completed,
            )
            for membership_id, count in counts.items()
        }

    async def review_pools(self, db: AsyncSession, task_id: uuid.UUID) -> ReviewPools:
        """Return the reviews nobody has and the items that wait for an arbiter or the leader.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        units = ReviewUnitRepository(db)
        runs = await units.current_runs(task_id)
        return ReviewPools(
            unassigned_reviews=await units.unassigned_count(task_id),
            disputes_pending=await ReviewRevisionRepository(db).items_to_rule_on(runs),
            exceptions_pending=await RulingCounts(db).open_exceptions(runs),
        )


TASK_WORKLOAD: TaskWorkloadReader = RecordedWorkload()
"""The workload source member management reads."""
