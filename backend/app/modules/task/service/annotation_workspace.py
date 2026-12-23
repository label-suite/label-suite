"""The annotation workspace of one annotator: the frame, the left column and a question (04-02)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.schemas import PaginatedResponse
from app.modules.task.schemas import (
    AnnotationWorkspaceData,
    AnnotationWorkspaceItemContentData,
    AnnotationWorkspaceItemData,
)
from app.modules.task.work_states import RunType

__all__ = ["AnnotationWorkspaceService", "get_annotation_workspace_service"]


class AnnotationWorkspaceService:
    """Answers for one granted annotator; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def open(
        self, grant: AccessGrant, run_type: RunType, wanted: str | None, locale: str
    ) -> AnnotationWorkspaceData:
        """Return the frame."""
        raise NotImplementedError

    async def items(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[AnnotationWorkspaceItemData]:
        """Return one page of the left column."""
        raise NotImplementedError

    async def item(
        self, grant: AccessGrant, run_type: RunType, item_id: str
    ) -> AnnotationWorkspaceItemContentData:
        """Return one question."""
        raise NotImplementedError


def get_annotation_workspace_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnnotationWorkspaceService:
    """FastAPI dependency: an ``AnnotationWorkspaceService`` over the request's session."""
    return AnnotationWorkspaceService(db)
