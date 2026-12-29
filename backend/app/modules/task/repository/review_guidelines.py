"""The instructions a run was published with, for a reviewer (repository layer; 04-02 §右欄).

Both groups come together here, those for annotators and those for reviewers. What an annotator
reads has a file of its own (``annotation_workspace``), which never selects the second group and
must not use this one.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import TaskGuidelineVersion, TaskRun

__all__ = ["GroupGuideline", "ReviewGuidelineRepository", "RunGuideline"]


@dataclass(frozen=True, slots=True)
class GroupGuideline:
    """The instructions for one group.

    Attributes:
        text: The text; empty without any.
        assets: The attachments, in upload order: object key, file name, media type and size.
    """

    text: str = field(repr=False)
    assets: Sequence[Mapping[str, Any]] = field(repr=False)


@dataclass(frozen=True, slots=True)
class RunGuideline:
    """The version a run keeps, whatever was saved later."""

    version_id: uuid.UUID
    annotator: GroupGuideline
    reviewer: GroupGuideline


class ReviewGuidelineRepository:
    """Reads the instructions of a run; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def of_run(self, run_id: uuid.UUID) -> RunGuideline:
        """Return the instructions the run was published with, in one statement.

        Raises:
            sqlalchemy.exc.NoResultFound: There is no such run; a programming error.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        version = TaskGuidelineVersion
        found = await self._session.execute(
            select(
                version.id,
                version.annotator_guideline_text,
                version.annotator_guideline_assets,
                version.reviewer_guideline_text,
                version.reviewer_guideline_assets,
            )
            .join(TaskRun, TaskRun.guideline_version_id == version.id)
            .where(TaskRun.id == run_id)
        )
        version_id, annotator_text, annotator_assets, reviewer_text, reviewer_assets = found.one()
        return RunGuideline(
            version_id,
            GroupGuideline(annotator_text, tuple(annotator_assets)),
            GroupGuideline(reviewer_text, tuple(reviewer_assets)),
        )
