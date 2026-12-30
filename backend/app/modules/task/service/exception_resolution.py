"""Resolving what an arbiter took neither side of (final-exceptions; tasks 4.1)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.schemas.exceptions import (
    ExceptionResolutionData,
    ExceptionResolutionRequest,
)
from app.modules.task.work_states import RunType

__all__ = ["ExceptionResolutionService", "get_exception_resolution_service"]


class ExceptionResolutionService:
    """Resolves the items of one granted project leader; nothing is found yet."""

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def resolve(
        self,
        _grant: AccessGrant,
        _run_type: RunType,
        _exception_id: str,
        _request: ExceptionResolutionRequest,
    ) -> ExceptionResolutionData:
        """Find nothing.

        Raises:
            NotFoundError: Always.
        """
        raise NotFoundError


def get_exception_resolution_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ExceptionResolutionService:
    """FastAPI dependency: an ``ExceptionResolutionService`` over the request's session."""
    return ExceptionResolutionService(db)
