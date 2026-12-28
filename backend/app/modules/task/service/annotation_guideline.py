"""The files of an annotator's instructions, and that they were read (04-02 §右欄, §指引閘門).

Which group and which version is never up to the request (design D1, D2): it is the annotators'
group of the version the run was published with, and only for somebody who has items of that run.
The version a request names is compared with that one and selects nothing. So whatever is not in
there answers alike, after the same reads: a file of the reviewers, of a version saved later or
earlier, of another task, and one that never was (Hard Rule 6). No item, answer or progress of
anybody else is read, and nothing is refused to somebody who has not confirmed.
"""

import uuid
from dataclasses import replace
from datetime import datetime
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.config import Settings
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.upload_storage import UploadStorage
from app.modules.task.guideline_attachments import served_media_type
from app.modules.task.guideline_confirmation_rules import (
    AnnotatorGuideline,
    confirmation_required,
)
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationWorkspaceRepository,
    GuidelineConfirmationRepository,
)
from app.modules.task.service.annotation_tasks import find_granted_task
from app.modules.task.service.annotator_work import AnnotatorWorkReader, ShareKey
from app.modules.task.service.guideline_files import GuidelineAttachmentFile, GuidelineFileOpener
from app.modules.task.work_states import RunType

__all__ = ["AnnotationGuidelineService", "get_annotation_guideline_service"]


class AnnotationGuidelineService:
    """Answers for one granted annotator; commits only a confirmation.

    Args:
        db: The request's session.
        storage: The private upload storage of the files.
        clock: The current time, read once per request.
    """

    def __init__(self, db: AsyncSession, *, storage: UploadStorage, clock: Clock = utc_now) -> None:
        self._db = db
        self._clock = clock
        self._files = GuidelineFileOpener(storage)
        self._tasks = AnnotationTaskRepository(db)
        self._work = AnnotatorWorkReader(db)
        self._workspace = AnnotationWorkspaceRepository(db)
        self._confirmations = GuidelineConfirmationRepository(db)

    async def file(
        self, grant: AccessGrant, run_type: RunType, guideline_id: str | None, index: int | None
    ) -> GuidelineAttachmentFile:
        """Open one file of the instructions; the database is let go of before.

        Args:
            grant: The grant of an annotator.
            run_type: The stage.
            guideline_id: The version the page has, as it came.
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
        task_id, guideline = await self._pinned(grant, run_type, self._clock())
        if str(guideline.version_id) != guideline_id:
            raise NotFoundError
        if index is None or index >= len(guideline.assets):
            raise NotFoundError
        file = await self._files.open(task_id, guideline.version_id, index, guideline.assets[index])
        return replace(file, media_type=served_media_type(file.media_type))

    async def confirm(self, grant: AccessGrant, run_type: RunType, guideline_id: uuid.UUID) -> None:
        """Record that the caller has read the instructions; nothing when that is not asked for.

        Doing it again changes nothing, not even the time.

        Args:
            grant: The grant of an annotator.
            run_type: The stage.
            guideline_id: The version the page showed.

        Raises:
            NotFoundError: It is not the version the caller works by now; nothing is recorded.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        now = self._clock()
        _, guideline = await self._pinned(grant, run_type, now)
        if guideline.version_id != guideline_id:
            raise NotFoundError
        if not confirmation_required(guideline):
            return
        try:
            await self._confirmations.add(grant.principal.user_id, guideline.version_id, now)
            await self._db.commit()
        except BaseException:
            await self._db.rollback()
            raise

    async def _pinned(
        self, grant: AccessGrant, run_type: RunType, now: datetime
    ) -> tuple[uuid.UUID, AnnotatorGuideline]:
        """Return the task and the guideline of the run the caller has items of.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, the stage has no run, or
                the caller has no item of it.
        """
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is None:
                raise NotFoundError
            share = ShareKey(row.membership_id, run_id)
            if not (await self._work.read([share], now=now))[share].item_count:
                raise NotFoundError
            return row.task_id, await self._workspace.annotator_guideline(
                run_id, grant.principal.user_id
            )


def get_annotation_guideline_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> AnnotationGuidelineService:
    """FastAPI dependency: the service over the request's session and the upload storage."""
    settings: Settings = request.app.state.settings
    return AnnotationGuidelineService(db, storage=UploadStorage(settings.upload_storage_root))
