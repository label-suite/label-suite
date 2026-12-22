"""Reading a task's overview (spec task-overview; system-design §讀取)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.modules.task.schemas import TaskOverviewData

__all__ = ["TaskOverviewService", "get_task_overview_service"]


class TaskOverviewService:
    """Answers the overview for one granted caller; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def get(self, grant: AccessGrant) -> TaskOverviewData:
        """Return the granted task's overview."""
        raise NotImplementedError


def get_task_overview_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskOverviewService:
    """FastAPI dependency: a ``TaskOverviewService`` over the request's session."""
    return TaskOverviewService(db)
