"""One page of an annotator's own items in a stage (spec 04-01)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.schemas import PaginatedResponse
from app.modules.task.schemas import AnnotationItemData, AnnotationItemStatus
from app.modules.task.work_states import RunType

__all__ = ["AnnotationItemService", "get_annotation_item_service"]


class AnnotationItemService:
    """Answers for one granted caller; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list(
        self,
        grant: AccessGrant,
        run_type: RunType,
        status: AnnotationItemStatus | None,
        limit: int,
        offset: int,
    ) -> PaginatedResponse[AnnotationItemData]:
        """Return one page of the caller's own items, in list order."""
        raise NotImplementedError


def get_annotation_item_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnnotationItemService:
    """FastAPI dependency: an ``AnnotationItemService`` over the request's session."""
    return AnnotationItemService(db)
