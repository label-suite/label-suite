"""Reads and writes of a task's review roster (repository layer; B1, B4, B5).

A roster row counts only while its reviewer membership is ``active``: a disabled
reviewer's row is kept, and counts again once the reviewer is enabled. Nothing here
commits: the caller owns the transaction.
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskMembership, TaskReviewerRosterMember

__all__ = ["ReviewRosterRepository", "RosterCounts"]


@dataclass(frozen=True)
class RosterCounts:
    """How many active reviewers a task's roster holds.

    Attributes:
        reviewers: Active reviewers on the roster.
        arbiters: Those of them who also arbitrate.
    """

    reviewers: int
    arbiters: int


class ReviewRosterRepository:
    """Reads and writes ``task_reviewer_roster_member``; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def counts(self, task_id: uuid.UUID) -> RosterCounts:
        """Return the counts of the task's effective roster.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        roster = TaskReviewerRosterMember
        row = (
            await self._session.execute(
                select(
                    func.count(),
                    func.coalesce(func.sum(case((roster.can_arbitrate, 1), else_=0)), 0),
                )
                .select_from(roster)
                .join(
                    TaskMembership,
                    (TaskMembership.id == roster.reviewer_membership_id)
                    & (TaskMembership.task_id == roster.task_id),
                )
                .where(
                    roster.task_id == task_id,
                    TaskMembership.task_role == "reviewer",
                    TaskMembership.membership_status == "active",
                )
            )
        ).one()
        return RosterCounts(reviewers=int(row[0]), arbiters=int(row[1]))
