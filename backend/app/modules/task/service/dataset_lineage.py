"""Reading where a task's data came from (spec 05-03 §誰讀得到什麼).

``TaskDatasetLineageService.get`` runs after ``require_permission(dataset.ingestion.view)``
has granted the request, which only a project leader can pass. It only reads, and only the
version the task is bound to now.
"""

import uuid
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.dataset.service import VersionLineage, version_lineage
from app.modules.task.repository import TaskCreationRepository
from app.modules.task.schemas import (
    TaskDatasetLineageData,
    TaskDatasetSourceData,
    TaskDatasetVersionData,
)
from app.modules.task.service.dataset_rereading import reread_when_replaced

__all__ = ["TaskDatasetLineageService", "get_task_dataset_lineage_service"]


def _version(found: VersionLineage) -> TaskDatasetVersionData:
    if found.state != "sealed" or found.digest is None or found.sealed_at is None:
        raise RuntimeError("bound_dataset_version_not_sealed")
    return TaskDatasetVersionData(
        dataset_id=found.dataset_id,
        version_id=found.version_id,
        version_no=found.version_no,
        parent_version_no=found.parent_version_no,
        state="sealed",
        digest=found.digest,
        created_at=found.created_at,
        sealed_at=found.sealed_at,
        item_count=sum(source.item_count for source in found.sources),
        sources=[
            TaskDatasetSourceData(
                ordinal=source.ordinal,
                digest=source.digest,
                record_path=source.record_path,
                preprocessing_version=source.preprocessing_version,
                item_count=source.item_count,
            )
            for source in found.sources
        ],
    )


class TaskDatasetLineageService:
    """Reads the lineage of a task's dataset; writes nothing.

    Args:
        db: The async session of the current request.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db
        self._tasks = TaskCreationRepository(db)

    async def get(self, grant: AccessGrant) -> TaskDatasetLineageData:
        """Return the version the task is bound to with its source files.

        Args:
            grant: The grant of ``dataset.ingestion.view`` in one task.

        Raises:
            NotFoundError: The grant names no task.
        """
        task_id = grant.task_id
        if task_id is None:
            raise NotFoundError
        return await reread_when_replaced(lambda: self._lineage(task_id))

    async def _lineage(self, task_id: uuid.UUID) -> TaskDatasetLineageData:
        version_id = await self._tasks.dataset_version_of(task_id)
        found = None if version_id is None else await version_lineage(self._db, version_id)
        return TaskDatasetLineageData(version=None if found is None else _version(found))


def get_task_dataset_lineage_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskDatasetLineageService:
    """FastAPI dependency: the service over the request's session."""
    return TaskDatasetLineageService(db)
