"""Which tasks somebody can work on, and which run each stage shows (repository layer; B1, B5)."""

import uuid

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskRun

__all__ = ["AnnotationTaskRepository"]


class AnnotationTaskRepository:
    """Reads tasks as their annotators and reviewers see them; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def is_published(self, task_id: uuid.UUID) -> bool:
        """Return whether the task was ever published, that is, has any run.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return bool(await self._session.scalar(select(exists().where(TaskRun.task_id == task_id))))
