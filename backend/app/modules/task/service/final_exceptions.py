"""The list of the exception pool as the task's detail shows it (spec 03-03 §最終例外池)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.task.schemas.leader_rulings import FinalExceptionData
from app.modules.task.work_states import RunType

__all__ = ["FinalExceptionService", "get_final_exception_service"]


class FinalExceptionService:
    """Answers for one granted project leader; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def page(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int
    ) -> PaginatedResponse[FinalExceptionData]:
        """Return one page of what is left to resolve."""
        raise NotFoundError


def get_final_exception_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> FinalExceptionService:
    """FastAPI dependency: a ``FinalExceptionService`` over the request's session."""
    return FinalExceptionService(db)
