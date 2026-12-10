"""Data access of the task module (repository layer; backend-agent-rules B1, B4, B5).

``active_membership`` is the one place the SQL condition of an effective membership is
written: the row is ``active`` and its task is not archived. Task-scoped authorization, the
per-task cell report and any later list of "tasks I take part in" all filter through it, so
a removed membership or an archived task is invisible everywhere at once (task-layer-authz
design D3). Nothing here commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Collection

from sqlalchemy import ColumnElement, and_, exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TASK_ROLES, TaskRole
from app.modules.task.models import Task, TaskMembership

__all__ = ["TaskMembershipRepository", "active_membership"]


def active_membership(user_id: uuid.UUID) -> ColumnElement[bool]:
    """Return the condition that a ``task_membership`` row is the user's effective one.

    The row belongs to ``user_id``, its ``membership_status`` is ``active`` (invited,
    disabled and removed rows are not), and an ``EXISTS`` subquery confirms that its task
    is not archived. A membership of a task that does not exist cannot match either.

    Args:
        user_id: The account whose memberships are wanted.

    Returns:
        A SQL boolean expression over ``TaskMembership`` for a ``WHERE`` clause.
    """
    task_is_open = exists().where(
        Task.id == TaskMembership.task_id,
        Task.archived_at.is_(None),
    )
    return and_(
        TaskMembership.user_id == user_id,
        TaskMembership.membership_status == "active",
        task_is_open,
    )


class TaskMembershipRepository:
    """Reads ``task_membership``; never writes and never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def active_role_rows(
        self, task_ids: Collection[uuid.UUID], user_id: uuid.UUID
    ) -> list[tuple[uuid.UUID, TaskRole]]:
        """Return the user's effective ``(task_id, task_role)`` rows in the given tasks.

        One ``SELECT`` with ``active_membership``. A stored role that is not one of the
        three task roles is left out rather than passed on. The caller bounds the size of
        ``task_ids``; an empty collection still issues the query, so callers skip it.

        Args:
            task_ids: The tasks to read.
            user_id: The account whose roles are wanted.

        Returns:
            One pair per effective membership row, in no particular order.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            select(TaskMembership.task_id, TaskMembership.task_role).where(
                TaskMembership.task_id.in_(task_ids),
                active_membership(user_id),
            )
        )
        return [(task_id, role) for task_id, role in result.tuples() if role in TASK_ROLES]
