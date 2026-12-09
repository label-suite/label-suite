"""Business logic of the dashboard module and its dependency factory (system-design §dashboard)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import SystemRole
from app.core.authz import Authorizer, get_authorizer
from app.core.db import get_db
from app.core.permissions import PermissionKey
from app.modules.dashboard.schemas import DashboardEntryAccessData

__all__ = ["DashboardService", "get_dashboard_service"]


class DashboardService:
    """Answers which dashboard action entries the caller's system role may be shown.

    Args:
        db: The request's session; only read.
        authorizer: Tells whether a system role's cell is on.
    """

    def __init__(self, db: AsyncSession, *, authorizer: Authorizer) -> None:
        self._db = db
        self._authorizer = authorizer

    async def entry_access(self, role: SystemRole) -> DashboardEntryAccessData:
        """Return whether ``task.create`` and ``task.list.view`` are on for ``role``.

        A closed or missing cell is ``False``, never a refusal.

        Args:
            role: The caller's system role, read from the authorized principal.

        Returns:
            The two booleans.

        Raises:
            Exception: Whatever the matrix provider raises, unchanged: a failed read is
                a server fault and is not reported as a closed cell.
        """
        can_create = await self._authorizer.allows_system_role(
            PermissionKey.TASK_CREATE, role, self._db
        )
        can_view = await self._authorizer.allows_system_role(
            PermissionKey.TASK_LIST_VIEW, role, self._db
        )
        return DashboardEntryAccessData(can_create_task=can_create, can_view_task_list=can_view)


def get_dashboard_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    authorizer: Annotated[Authorizer, Depends(get_authorizer)],
) -> DashboardService:
    """FastAPI dependency: a ``DashboardService`` over the request's session."""
    return DashboardService(db, authorizer=authorizer)
