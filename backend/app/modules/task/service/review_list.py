"""A reviewer's annotation list, with one row for each of his review units.

Spec 04-01 §審核員視圖的清單; reviewer-list-rows system-design §一頁怎麼組.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.schemas.review_list import (
    ReviewListItemData,
    ReviewListUnitData,
    ReviewUnitPageData,
)
from app.modules.task.search_rules import Search
from app.modules.task.work_states import ReviewUnitState, RunType

__all__ = ["ReviewListService", "ReviewQuery", "get_review_list_service"]


@dataclass(frozen=True, slots=True)
class ReviewQuery:
    """Which of his units a reviewer asks for; what is given has to hold together.

    Attributes:
        state: Only the units in this state, or ``None`` for all of them.
        search: Only the units it finds, or ``None`` for all of them.
    """

    state: ReviewUnitState | None = None
    search: Search | None = None


class ReviewListService:
    """Answers for one granted reviewer; reads only.

    Args:
        db: The request's session; only read.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def list(
        self,
        grant: AccessGrant,
        run_type: RunType,
        query: ReviewQuery,
        limit: int,
        offset: int,
        locale: str,
    ) -> ReviewUnitPageData:
        """Return one page of the caller's review units, in the stage's list order."""
        rows: Sequence[ReviewListUnitData] = ()
        return ReviewUnitPageData(items=[*rows], total=0, limit=limit, offset=offset, unit_count=0)

    async def item(self, grant: AccessGrant, run_type: RunType, item_id: str) -> ReviewListItemData:
        """Return the answers of one item.

        Raises:
            NotFoundError: The caller has no unit of such an item.
        """
        raise NotFoundError


def get_review_list_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ReviewListService:
    """FastAPI dependency: a ``ReviewListService`` over the request's session."""
    return ReviewListService(db)
