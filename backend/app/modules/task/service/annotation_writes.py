"""Saving and submitting an annotator's answer (spec 04-02 §儲存草稿與提交)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.repository import AnnotationTaskRepository, AnnotatorShareRepository
from app.modules.task.schemas import (
    AnnotationSubmissionData,
    AnnotationWriteData,
    AnnotationWriteRequest,
)
from app.modules.task.service.annotation_tasks import find_granted_task
from app.modules.task.service.annotator_work import ShareKey
from app.modules.task.work_states import RunType

__all__ = ["AnnotationWriteService", "get_annotation_write_service"]


class AnnotationWriteService:
    """Writes the answers of one granted annotator."""

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def save_draft(
        self, grant: AccessGrant, run_type: RunType, item_id: str, body: AnnotationWriteRequest
    ) -> AnnotationWriteData:
        """Save a draft."""
        await self._find(grant, run_type, item_id)
        raise NotImplementedError

    async def submit(
        self, grant: AccessGrant, run_type: RunType, item_id: str, body: AnnotationWriteRequest
    ) -> AnnotationSubmissionData:
        """Submit an answer."""
        await self._find(grant, run_type, item_id)
        raise NotImplementedError

    async def _find(self, grant: AccessGrant, run_type: RunType, item_id: str) -> None:
        from uuid import UUID

        async with read_snapshot(self._db):
            row = await find_granted_task(AnnotationTaskRepository(self._db), grant)
            run_id = row.run_id(run_type)
            try:
                wanted = UUID(item_id)
            except ValueError:
                raise NotFoundError from None
            if run_id is None or not await AnnotatorShareRepository(self._db).holds(
                ShareKey(row.membership_id, run_id), wanted
            ):
                raise NotFoundError


def get_annotation_write_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnnotationWriteService:
    """FastAPI dependency: an ``AnnotationWriteService`` over the request's session."""
    return AnnotationWriteService(db)
