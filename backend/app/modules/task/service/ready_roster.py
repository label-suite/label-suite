"""Which reviewers can review (spec 03-03 §試標回合與修訂紀錄 第 24 條; next-step-links D1).

A reviewer has to be active in the task and to have a platform account that can be used. The
repository answers the first; ``ready_reviewers`` is the one place that asks for the second, so
everything that counts reviewers who can review counts the same people. ``ready_roster`` is those
on the review roster, and ``assignable`` those of them who get reviews (spec 04-02 §審核指派; an
arbiter never does): the same condition decides who a review goes to and whether anybody is left
when a reviewer is disabled. It only reads.
"""

import uuid
from collections.abc import Iterable, Sequence

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.task.repository import RosterRow, active_reviewers
from app.modules.task.service import member_directory

__all__ = ["assignable", "ready_reviewers", "ready_roster"]


def _ready(db: Session, rows: Sequence[RosterRow]) -> tuple[RosterRow, ...]:
    usable = member_directory.usable(db, {row.user_id for row in rows})
    return tuple(row for row in rows if row.user_id in usable)


async def ready_reviewers(db: AsyncSession, rows: Sequence[RosterRow]) -> tuple[RosterRow, ...]:
    """Return the reviewers of ``rows`` who can review, in the same order.

    Args:
        db: The caller's session; only read.
        rows: Active reviewers of a task, as ``ReviewRosterRepository.effective`` returns them.

    Returns:
        Those whose platform account is neither disabled nor deleted; an account that is not
        found does not count either.

    Raises:
        Exception: Whatever the read of the accounts raises, unchanged.
    """
    return await db.run_sync(_ready, rows)


def ready_roster(db: Session, task_id: uuid.UUID) -> tuple[RosterRow, ...]:
    """Return the reviewers on the task's roster who can review, in roster order.

    It takes a sync session, because background work decides by it too; a request passes it to
    ``AsyncSession.run_sync``. Read it again for every decision: accounts change without the task
    knowing. It sends the same two statements whoever is on the roster.

    Raises:
        Exception: Whatever a read raises, unchanged.
    """
    return _ready(db, [row for row in active_reviewers(db, task_id) if row.selected])


def assignable(roster: Iterable[RosterRow]) -> tuple[RosterRow, ...]:
    """Return those of ``roster`` who get reviews: everybody who does not arbitrate."""
    return tuple(row for row in roster if not row.arbiter)
