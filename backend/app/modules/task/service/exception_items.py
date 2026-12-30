"""What a project leader reads of the exceptions of a task (final-exceptions; tasks 3.3)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.task.schemas.exceptions import (
    ExceptionItemContentData,
    ExceptionItemData,
    ExceptionWorkspaceData,
)
from app.modules.task.work_states import RunType

__all__ = ["ExceptionItemService", "get_exception_item_service"]


class ExceptionItemService:
    """Answers for one granted project leader; nothing is found yet."""

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def frame(
        self, _grant: AccessGrant, _run_type: RunType, _locale: str
    ) -> ExceptionWorkspaceData:
        """Find nothing.

        Raises:
            NotFoundError: Always.
        """
        raise NotFoundError

    async def page(
        self, _grant: AccessGrant, _run_type: RunType, _limit: int, _offset: int, _locale: str
    ) -> PaginatedResponse[ExceptionItemData]:
        """Find nothing.

        Raises:
            NotFoundError: Always.
        """
        raise NotFoundError

    async def item(
        self, _grant: AccessGrant, _run_type: RunType, _exception_id: str
    ) -> ExceptionItemContentData:
        """Find nothing.

        Raises:
            NotFoundError: Always.
        """
        raise NotFoundError


def get_exception_item_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ExceptionItemService:
    """FastAPI dependency: an ``ExceptionItemService`` over the request's session."""
    return ExceptionItemService(db)
