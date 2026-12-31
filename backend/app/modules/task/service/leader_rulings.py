"""Ruling on disputes nobody can arbitrate, as the project leader (spec 03-03 §負責人裁定)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.schemas.arbitration import ReviewArbitrationRequest
from app.modules.task.schemas.leader_rulings import (
    LeaderRulingData,
    LeaderRulingPageData,
    LeaderRulingUnitData,
)
from app.modules.task.work_states import RunType

__all__ = ["LeaderRulingService", "get_leader_ruling_service"]


class LeaderRulingService:
    """Answers for one granted project leader.

    Args:
        db: The request's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def page(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> LeaderRulingPageData:
        """Return one page of the units he can rule on."""
        raise NotFoundError

    async def unit(
        self, grant: AccessGrant, run_type: RunType, unit_id: str
    ) -> LeaderRulingUnitData:
        """Return one unit he can rule on."""
        raise NotFoundError

    async def rule(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: str,
        request: ReviewArbitrationRequest,
    ) -> LeaderRulingData:
        """Rule on every item in dispute in a unit."""
        raise NotFoundError


def get_leader_ruling_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> LeaderRulingService:
    """FastAPI dependency: a ``LeaderRulingService`` over the request's session."""
    return LeaderRulingService(db)
