"""What the annotation workspace reads on its own (repository layer; B1, B5).

The guideline of a run, and of it only what is for annotators: the reviewers' text and files are
columns of the same row and are never selected here. Of the confirmations only the caller's own
is looked at, and only whether there is one.
"""

import uuid

from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.guideline_confirmation_rules import AnnotatorGuideline
from app.modules.task.models import (
    Task,
    TaskGuidelineConfirmation,
    TaskGuidelineVersion,
    TaskRun,
)

__all__ = ["AnnotationWorkspaceRepository"]


class AnnotationWorkspaceRepository:
    """Reads for the workspace; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def annotator_guideline(
        self, run_id: uuid.UUID, user_id: uuid.UUID
    ) -> AnnotatorGuideline:
        """Return the guideline for annotators the run was published with, in one statement.

        Args:
            run_id: The run.
            user_id: The caller, whose confirmation it is about.

        Raises:
            sqlalchemy.exc.NoResultFound: There is no such run; a programming error.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        confirmed = exists().where(
            TaskGuidelineConfirmation.user_id == user_id,
            TaskGuidelineConfirmation.guideline_version_id == TaskGuidelineVersion.id,
        )
        found = await self._session.execute(
            select(
                TaskGuidelineVersion.id,
                Task.force_guideline,
                TaskGuidelineVersion.annotator_guideline_text,
                TaskGuidelineVersion.annotator_guideline_assets,
                confirmed,
            )
            .select_from(TaskGuidelineVersion)
            .join(TaskRun, TaskRun.guideline_version_id == TaskGuidelineVersion.id)
            .join(Task, Task.id == TaskRun.task_id)
            .where(TaskRun.id == run_id)
        )
        version_id, forced, text, assets, has_confirmed = found.one()
        return AnnotatorGuideline(
            version_id=version_id,
            forced=forced,
            text=text,
            assets=tuple(assets),
            confirmed=has_confirmed,
        )
