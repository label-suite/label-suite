"""The files of the instructions of both groups (spec 04-02 §右欄 第 11、12 條).

A reviewer reads them, and a project leader while he resolves exceptions.

They are those of the version the run was published with; the version a request names is compared
with that one and selects nothing. Whatever cannot be read answers alike. What an annotator reads
has a service of its own, which knows nothing of the reviewers' group (design D1).
"""

from dataclasses import replace
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.config import Settings
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.upload_storage import UploadStorage
from app.modules.task.guideline_attachments import served_media_type
from app.modules.task.repository import AnnotationTaskRepository
from app.modules.task.repository.review_guidelines import (
    GroupGuideline,
    ReviewGuidelineRepository,
    RunGuideline,
)
from app.modules.task.schemas import GuidelineGroup
from app.modules.task.schemas.review_workspace import ReviewGuidelineGroupData
from app.modules.task.service.annotation_tasks import find_granted_task
from app.modules.task.service.guideline_files import GuidelineAttachmentFile, GuidelineFileOpener
from app.modules.task.service.workspace_parts import guideline_file_data
from app.modules.task.work_states import RunType

__all__ = [
    "ReviewGuidelineService",
    "get_review_guideline_service",
    "guideline_groups_data",
]


def guideline_groups_data(told: RunGuideline | None) -> list[ReviewGuidelineGroupData]:
    """Return the instructions for annotators and those for reviewers.

    Both are there also when a group has none, or ``told`` is ``None`` before a stage has a run.
    """
    none = GroupGuideline("", ())
    groups: tuple[tuple[GuidelineGroup, GroupGuideline], ...] = (
        ("annotator", none if told is None else told.annotator),
        ("reviewer", none if told is None else told.reviewer),
    )
    return [
        ReviewGuidelineGroupData(
            group=group, text=each.text, files=guideline_file_data(each.assets)
        )
        for group, each in groups
    ]


class ReviewGuidelineService:
    """Opens the files of the instructions for one granted reviewer or project leader.

    Args:
        db: The request's session; only read.
        storage: The private upload storage of the files.
    """

    def __init__(self, db: AsyncSession, *, storage: UploadStorage) -> None:
        self._db = db
        self._files = GuidelineFileOpener(storage)
        self._tasks = AnnotationTaskRepository(db)
        self._guidelines = ReviewGuidelineRepository(db)

    async def file(
        self,
        grant: AccessGrant,
        run_type: RunType,
        guideline_id: str | None,
        group: str,
        index: int | None,
    ) -> GuidelineAttachmentFile:
        """Open one file of the instructions; the database is let go of before.

        Args:
            grant: The grant of a reviewer, who needs no unit and no place on the roster, or of
                a project leader.
            run_type: The stage.
            guideline_id: The version the page has, as it came.
            group: Whom the instructions are for, as it came.
            index: The file's place, or ``None`` when what came is no place.

        Returns:
            The open file with the type it is served as; whoever sends it closes it.

        Raises:
            NotFoundError: Any of it is not what the caller may read now, or the storage does not
                hold the file; which one is never told.
            UploadStorageError: The storage failed to open the file.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is None:
                raise NotFoundError
            guideline = await self._guidelines.of_run(run_id)
        groups = {"annotator": guideline.annotator, "reviewer": guideline.reviewer}
        if str(guideline.version_id) != guideline_id or group not in groups:
            raise NotFoundError
        assets = groups[group].assets
        if index is None or index >= len(assets):
            raise NotFoundError
        file = await self._files.open(row.task_id, guideline.version_id, index, assets[index])
        return replace(file, media_type=served_media_type(file.media_type))


def get_review_guideline_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> ReviewGuidelineService:
    """FastAPI dependency: the service over the request's session and the upload storage."""
    settings: Settings = request.app.state.settings
    return ReviewGuidelineService(db, storage=UploadStorage(settings.upload_storage_root))
