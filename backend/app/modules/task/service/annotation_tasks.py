"""The tasks somebody can annotate or review, and one of them in detail (spec 04-01)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.schemas import PaginatedResponse
from app.modules.task.schemas import AnnotationTaskData, AnnotationTaskOptionData
from app.modules.task.work_states import RunType

__all__ = ["AnnotationTaskService", "get_annotation_task_service"]


class AnnotationTaskService:
    """Answers for one caller; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list(
        self, principal: Principal, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[AnnotationTaskOptionData]:
        """Return one page of the tasks the caller can work on, a row per role."""
        raise NotImplementedError

    async def get(self, grant: AccessGrant, run_type: RunType, locale: str) -> AnnotationTaskData:
        """Return the granted task as the acting role sees it in one stage."""
        raise NotImplementedError


def get_annotation_task_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnnotationTaskService:
    """FastAPI dependency: an ``AnnotationTaskService`` over the request's session."""
    return AnnotationTaskService(db)
