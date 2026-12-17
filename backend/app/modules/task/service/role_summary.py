"""The signed-in caller's task roles (spec 07-01 側欄; design D11; clarification Q10).

``TaskRoleSummaryService`` needs only the caller: it reads their effective memberships
(``active_membership``: active and in a task that is not archived; a completed task counts)
and answers the distinct role names in the fixed order, never a task. It does not look at
the permission matrix, like the current session. It only reads.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.db import get_db
from app.core.permissions import TASK_ROLES
from app.modules.task.repository import TaskMembershipRepository
from app.modules.task.schemas import TaskRoleSummaryData

__all__ = ["TaskRoleSummaryService", "get_task_role_summary_service"]


class TaskRoleSummaryService:
    """Answers the caller's effective task roles; reads only.

    Args:
        db: The request's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._memberships = TaskMembershipRepository(db)

    async def summarize(self, principal: Principal) -> TaskRoleSummaryData:
        """Return the caller's effective task roles, project leader first.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        held = await self._memberships.held_roles(principal.user_id)
        return TaskRoleSummaryData(held_roles=[role for role in TASK_ROLES if role in held])


def get_task_role_summary_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskRoleSummaryService:
    """FastAPI dependency: a ``TaskRoleSummaryService`` over the request's session."""
    return TaskRoleSummaryService(db)
