"""Reads and writes of a task's review roster (repository layer; B1, B4, B5).

A roster row counts only while its reviewer membership is ``active``: a disabled
reviewer's row is kept, and counts again once the reviewer is enabled. Nothing here
commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import and_, case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import constant
from app.modules.task.models import TaskMembership, TaskReviewerRosterMember

__all__ = ["ReviewRosterRepository", "RosterCounts", "RosterEntry", "RosterRow", "active_reviewers"]


@dataclass(frozen=True)
class RosterRow:
    """One active reviewer of a task and where they stand on the roster.

    Attributes:
        membership_id: The reviewer's membership.
        user_id: The reviewer's account.
        joined_at: When the membership was created (UTC).
        selected: Whether the reviewer is on the roster.
        arbiter: Whether the reviewer also arbitrates.
        sort_order: The roster position, or ``None`` when not on the roster.
    """

    membership_id: uuid.UUID
    user_id: uuid.UUID
    joined_at: datetime
    selected: bool
    arbiter: bool
    sort_order: int | None


@dataclass(frozen=True)
class RosterEntry:
    """One reviewer a roster save puts on the roster.

    Attributes:
        membership_id: The reviewer's membership.
        arbiter: Whether the reviewer also arbitrates.
    """

    membership_id: uuid.UUID
    arbiter: bool


def _active_reviewers(task_id: uuid.UUID) -> Any:
    """Return the ``SELECT`` of the ids of a task's active reviewer memberships."""
    return select(TaskMembership.id).where(
        TaskMembership.task_id == task_id,
        TaskMembership.task_role == "reviewer",
        TaskMembership.membership_status == constant("active"),
    )


@dataclass(frozen=True)
class RosterCounts:
    """How many active reviewers a task's roster holds.

    Attributes:
        reviewers: Active reviewers on the roster.
        arbiters: Those of them who also arbitrate.
    """

    reviewers: int
    arbiters: int


def active_reviewers(session: Session, task_id: uuid.UUID) -> list[RosterRow]:
    """Return every active reviewer of the task, roster members first in roster order.

    The others follow by when they joined, then by membership id.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    roster = TaskReviewerRosterMember
    result = session.execute(
        select(
            TaskMembership.id,
            TaskMembership.user_id,
            TaskMembership.created_at,
            roster.reviewer_membership_id,
            roster.can_arbitrate,
            roster.sort_order,
        )
        .outerjoin(
            roster,
            and_(
                roster.task_id == TaskMembership.task_id,
                roster.reviewer_membership_id == TaskMembership.id,
            ),
        )
        .where(
            TaskMembership.task_id == task_id,
            TaskMembership.task_role == "reviewer",
            TaskMembership.membership_status == constant("active"),
        )
    )
    rows = [
        RosterRow(
            membership_id=row.id,
            user_id=row.user_id,
            joined_at=row.created_at,
            selected=row.reviewer_membership_id is not None,
            arbiter=bool(row.can_arbitrate),
            sort_order=row.sort_order,
        )
        for row in result
    ]
    return sorted(
        rows,
        key=lambda r: (
            not r.selected,
            r.sort_order if r.sort_order is not None else 0,
            r.joined_at,
            r.membership_id,
        ),
    )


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
                    TaskMembership.membership_status == constant("active"),
                )
            )
        ).one()
        return RosterCounts(reviewers=int(row[0]), arbiters=int(row[1]))

    async def effective(self, task_id: uuid.UUID) -> list[RosterRow]:
        """Return every active reviewer of the task, as ``active_reviewers`` does.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return await self._session.run_sync(active_reviewers, task_id)

    async def replace_active(self, task_id: uuid.UUID, entries: Sequence[RosterEntry]) -> None:
        """Make ``entries`` the roster rows of the task's active reviewers, in order.

        Rows of active reviewers are deleted and ``entries`` added with their position as
        ``sort_order``; rows of disabled reviewers are not touched. The caller has checked
        that every entry is an active reviewer of the task, once, and locked the task row.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        await self._session.execute(
            delete(TaskReviewerRosterMember).where(
                TaskReviewerRosterMember.task_id == task_id,
                TaskReviewerRosterMember.reviewer_membership_id.in_(_active_reviewers(task_id)),
            )
        )
        self._session.add_all(
            TaskReviewerRosterMember(
                task_id=task_id,
                reviewer_membership_id=entry.membership_id,
                can_arbitrate=entry.arbiter,
                sort_order=position,
            )
            for position, entry in enumerate(entries)
        )
        await self._session.flush()

    async def append(self, task_id: uuid.UUID, membership_id: uuid.UUID) -> None:
        """Put a reviewer who is not on the roster at its end, not as an arbiter.

        The end is after the kept rows of disabled reviewers too. The caller has locked the task.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        last = await self._session.scalar(
            select(func.max(TaskReviewerRosterMember.sort_order)).where(
                TaskReviewerRosterMember.task_id == task_id
            )
        )
        self._session.add(
            TaskReviewerRosterMember(
                task_id=task_id,
                reviewer_membership_id=membership_id,
                can_arbitrate=False,
                sort_order=0 if last is None else last + 1,
            )
        )
        await self._session.flush()

    async def delete_for(self, task_id: uuid.UUID, membership_id: uuid.UUID) -> None:
        """Delete the roster row of one membership, if it has one.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        await self._session.execute(
            delete(TaskReviewerRosterMember).where(
                TaskReviewerRosterMember.task_id == task_id,
                TaskReviewerRosterMember.reviewer_membership_id == membership_id,
            )
        )
