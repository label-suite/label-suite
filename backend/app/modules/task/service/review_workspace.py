"""The annotation workspace of a reviewer: the frame, the left column and a unit (spec 04-02)."""

from dataclasses import dataclass, field
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.task.schemas.review_workspace import (
    ReviewWorkspaceData,
    ReviewWorkspaceUnitContentData,
    ReviewWorkspaceUnitData,
)
from app.modules.task.work_states import RunType

__all__ = ["ReviewWorkspaceService", "WantedUnit", "get_review_workspace_service"]


@dataclass(frozen=True, slots=True)
class WantedUnit:
    """What an address names, as it came.

    Attributes:
        item_id: The item, or ``None`` without one.
        annotator_id: The annotator's membership, or ``None`` without one.
    """

    item_id: str | None = field(repr=False)
    annotator_id: str | None = field(repr=False)


class ReviewWorkspaceService:
    """Answers for one granted reviewer; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def open(
        self, grant: AccessGrant, run_type: RunType, wanted: WantedUnit, locale: str
    ) -> ReviewWorkspaceData:
        """Return the frame and the unit to open.

        Raises:
            NotFoundError: There is nothing to read yet.
        """
        raise NotFoundError

    async def units(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[ReviewWorkspaceUnitData]:
        """Return one page of the left column.

        Raises:
            NotFoundError: There is nothing to read yet.
        """
        raise NotFoundError

    async def unit(
        self, grant: AccessGrant, run_type: RunType, unit_id: str
    ) -> ReviewWorkspaceUnitContentData:
        """Return one unit.

        Raises:
            NotFoundError: There is nothing to read yet.
        """
        raise NotFoundError


def get_review_workspace_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ReviewWorkspaceService:
    """FastAPI dependency: a ``ReviewWorkspaceService`` over the request's session."""
    return ReviewWorkspaceService(db)
