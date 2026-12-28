"""Saving a reviewer's decisions before they are sent (spec 04-02 §決策草稿)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.schemas.review_workspace import ReviewDraftRequest, ReviewDraftSavedData
from app.modules.task.work_states import RunType

__all__ = ["ReviewDraftService", "get_review_draft_service"]


class ReviewDraftService:
    """Saves the decisions of one granted reviewer.

    Args:
        db: The request's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def save(
        self, grant: AccessGrant, run_type: RunType, unit_id: str, request: ReviewDraftRequest
    ) -> ReviewDraftSavedData:
        """Save all decisions on a unit.

        Raises:
            NotFoundError: There is no unit yet.
        """
        raise NotFoundError


def get_review_draft_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ReviewDraftService:
    """FastAPI dependency: a ``ReviewDraftService`` over the request's session."""
    return ReviewDraftService(db)
