"""Closing a task's current cycle and retrying its agreement (system-design §三個動作).

``TaskLifecycleService`` is what the lifecycle routes call after the grant and the shape of the
body were checked.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.modules.task.schemas import (
    TaskCycleClosureCreate,
    TaskCycleClosureData,
    TaskIaaRetryCreate,
    TaskIaaRetryData,
)

__all__ = ["TaskLifecycleService", "get_task_lifecycle_service"]


class TaskLifecycleService:
    """Moves a task on for one granted project leader and owns the transactions.

    Args:
        db: The request's session; written and committed.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def close(
        self, grant: AccessGrant, request: TaskCycleClosureCreate
    ) -> TaskCycleClosureData:
        """Close the task's current cycle: back to draft, or completed."""
        raise NotImplementedError

    async def retry_iaa(self, grant: AccessGrant, request: TaskIaaRetryCreate) -> TaskIaaRetryData:
        """Compute the agreement of the task's last ended round again."""
        raise NotImplementedError


def get_task_lifecycle_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskLifecycleService:
    """FastAPI dependency: a ``TaskLifecycleService`` over the request's session."""
    return TaskLifecycleService(db)
