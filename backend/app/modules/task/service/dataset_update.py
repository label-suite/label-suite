"""Replacing the source files of a draft task together with its basic info (#1200).

``TaskDatasetUpdateService`` runs after the route's grants: ``task.detail.edit``,
``dataset.ingestion.view`` and ``dataset.ingestion.create``, then the task is a draft.
``precheck`` compares the ``revision`` of the request's header before the router reads any of
the body, so an edit that is already out of date does not send its files for nothing.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.errors import TaskSettingsConflictError
from app.modules.task.repository import TaskSettingsRepository
from app.modules.task.schemas import TaskBasicInfoImpactData, TaskDatasetImpactDraft
from app.modules.task.task_settings_rules import updated_at_of

__all__ = ["TaskDatasetUpdateService", "get_task_dataset_update_service"]


class TaskDatasetUpdateService:
    """Checks and saves a change of a draft task's source files.

    Args:
        db: The async session of the current request.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._tasks = TaskSettingsRepository(db)

    async def precheck(self, grant: AccessGrant, revision: str) -> None:
        """Refuse a save that is out of date already, then release the connection.

        It only tells early: the conditional write of the save is what decides.

        Args:
            grant: The grant of the task-scoped request.
            revision: The ``revision`` the caller last read.

        Raises:
            NotFoundError: The task does not exist or was archived.
            TaskSettingsConflictError: ``revision`` is not the current one, or malformed.
            ValueError: The grant is not task-scoped.
        """
        if grant.task_id is None:
            raise ValueError("replacing a dataset needs a task-scoped grant")
        try:
            row = await self._tasks.find_settings(grant.task_id)
        finally:
            await self._db.rollback()
        if row is None:
            raise NotFoundError
        if updated_at_of(revision) != row.updated_at:
            raise TaskSettingsConflictError

    async def impact(
        self, grant: AccessGrant, draft: TaskDatasetImpactDraft, locale: str
    ) -> TaskBasicInfoImpactData:
        """Return what the save would reset, checking all that needs no file content.

        Args:
            grant: The grant of the task-scoped request.
            draft: The save without its files.
            locale: The request's language, for the defaults of a new output type.
        """
        raise NotImplementedError("createTaskDatasetImpact")


def get_task_dataset_update_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskDatasetUpdateService:
    """FastAPI dependency: the service over the request's session."""
    return TaskDatasetUpdateService(db)
