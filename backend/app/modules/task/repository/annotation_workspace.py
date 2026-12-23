"""What the annotation workspace reads on its own (repository layer; B1, B5).

The instructions of a run, and of those only the ones for annotators: the reviewers' and the list
of files are columns of the same row and are never selected here.
"""

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskGuidelineVersion, TaskRun

__all__ = ["AnnotationWorkspaceRepository"]


class AnnotationWorkspaceRepository:
    """Reads for the workspace; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def annotator_guideline(self, run_id: uuid.UUID) -> str:
        """Return the instructions for annotators the run was published with; empty without any.

        Raises:
            sqlalchemy.exc.NoResultFound: There is no such run; a programming error.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self._session.execute(
            select(TaskGuidelineVersion.annotator_guideline_text)
            .join(TaskRun, TaskRun.guideline_version_id == TaskGuidelineVersion.id)
            .where(TaskRun.id == run_id)
        )
        return found.scalar_one()
