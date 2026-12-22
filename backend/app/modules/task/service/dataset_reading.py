"""Reading what a project leader needs of an imported dataset to edit a draft (#1200).

``TaskDatasetReadingService`` runs after the route's grants: ``task.detail.edit``, then
``dataset.ingestion.view``, then the task is a draft. It reads only the version the task is
bound to now, and only its public part.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.modules.task.schemas import TaskDatasetData, TaskLabelPreviewData

__all__ = ["TaskDatasetReadingService", "get_task_dataset_reading_service"]


class TaskDatasetReadingService:
    """Reads the public part of a draft task's dataset; writes nothing.

    Args:
        db: The async session of the current request.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def get(self, grant: AccessGrant) -> TaskDatasetData:
        """Return the imported files, the public columns and the first records.

        Args:
            grant: The grant of ``dataset.ingestion.view`` in one draft task.
        """
        raise NotImplementedError("getTaskDataset")

    async def label_preview(self, grant: AccessGrant) -> TaskLabelPreviewData:
        """Return the input and evidence columns of the first record.

        Args:
            grant: The grant of ``dataset.ingestion.view`` in one draft task.
        """
        raise NotImplementedError("getTaskLabelPreview")


def get_task_dataset_reading_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskDatasetReadingService:
    """FastAPI dependency: the service over the request's session."""
    return TaskDatasetReadingService(db)
