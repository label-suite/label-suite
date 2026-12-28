"""The instructions a reviewer reads: those for annotators and those for reviewers (04-02 §右欄)."""

from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.config import Settings
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.upload_storage import UploadStorage
from app.modules.task.service.guideline_files import GuidelineAttachmentFile, GuidelineFileOpener
from app.modules.task.work_states import RunType

__all__ = ["ReviewGuidelineService", "get_review_guideline_service"]


class ReviewGuidelineService:
    """Opens the files of the instructions for one granted reviewer.

    Args:
        db: The request's session; only read.
        storage: The private upload storage of the files.
    """

    def __init__(self, db: AsyncSession, *, storage: UploadStorage) -> None:
        self._db = db
        self._files = GuidelineFileOpener(storage)

    async def file(
        self,
        grant: AccessGrant,
        run_type: RunType,
        guideline_id: str | None,
        group: str,
        index: int | None,
    ) -> GuidelineAttachmentFile:
        """Open one file of the instructions.

        Raises:
            NotFoundError: There is nothing to read yet.
        """
        raise NotFoundError


def get_review_guideline_service(
    request: Request, db: Annotated[AsyncSession, Depends(get_db)]
) -> ReviewGuidelineService:
    """FastAPI dependency: the service over the request's session and the upload storage."""
    settings: Settings = request.app.state.settings
    return ReviewGuidelineService(db, storage=UploadStorage(settings.upload_storage_root))
