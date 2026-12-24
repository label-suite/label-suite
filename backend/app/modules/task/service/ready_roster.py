"""Which reviewers can review (spec 03-03 §試標回合與修訂紀錄 第 24 條; next-step-links D1).

A reviewer has to be active in the task and to have a platform account that can be used. The
repository answers the first; ``ready_reviewers`` is the one place that asks for the second, so
everything that counts reviewers who can review counts the same people. It only reads.
"""

from collections.abc import Sequence

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository import RosterRow
from app.modules.task.service import member_directory

__all__ = ["ready_reviewers"]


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
    accounts = await member_directory.accounts(db, {row.user_id for row in rows})
    return tuple(
        row for row in rows if (account := accounts.get(row.user_id)) and account.is_active
    )
