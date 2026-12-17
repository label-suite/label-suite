"""Where member management reads a task's work numbers (task-members-settings design D8).

The member list's open annotations and review load, the review assignment counts and the
numbers in the disable and remove confirmations all read ``TASK_WORKLOAD``, so they come
from one derivation. The annotation and review tables do not exist yet, so the shipped
source is ``NoWorkRecorded``, which reports no work at all; a later change replaces it with
one that reads the real tables, without changing member management.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from typing import Protocol, runtime_checkable

from sqlalchemy.ext.asyncio import AsyncSession

__all__ = ["TASK_WORKLOAD", "NoWorkRecorded", "OpenWork", "ReviewPools", "TaskWorkloadReader"]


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
        disputes_pending: Disputes waiting for an arbiter.
        exceptions_pending: Exceptions waiting to be handled.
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


_NO_WORK = OpenWork(open_annotations=0, pending_reviews=0, completed_reviews=0)
_EMPTY_POOLS = ReviewPools(unassigned_reviews=0, disputes_pending=0, exceptions_pending=0)


class NoWorkRecorded:
    """The workload source while no work is recorded: every number is zero; reads nothing."""

    async def open_work(
        self, db: AsyncSession, task_id: uuid.UUID, membership_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, OpenWork]:
        """Return no work for every membership in ``membership_ids``."""
        return dict.fromkeys(membership_ids, _NO_WORK)

    async def review_pools(self, db: AsyncSession, task_id: uuid.UUID) -> ReviewPools:
        """Return empty review pools."""
        return _EMPTY_POOLS


TASK_WORKLOAD: TaskWorkloadReader = NoWorkRecorded()
"""The workload source member management reads."""
