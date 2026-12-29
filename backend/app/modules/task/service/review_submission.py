"""Sending a review of one unit (spec 04-02 §送出審核與定稿; annotation-review-submission D1)."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.modules.task.schemas.review_submission import (
    ReviewSubmissionData,
    ReviewSubmissionRequest,
)
from app.modules.task.work_states import RunType

__all__ = ["ReviewSubmissionService", "get_review_submission_service"]


class ReviewSubmissionService:
    """Sends the reviews of one granted reviewer.

    Args:
        db: The request's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def submit(
        self,
        grant: AccessGrant,  # noqa: ARG002
        run_type: RunType,  # noqa: ARG002
        unit_id: str,  # noqa: ARG002
        request: ReviewSubmissionRequest,  # noqa: ARG002
    ) -> ReviewSubmissionData:
        """Find no unit to review: nothing can be sent yet.

        Raises:
            NotFoundError: Always.
        """
        raise NotFoundError


def get_review_submission_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ReviewSubmissionService:
    """FastAPI dependency: a ``ReviewSubmissionService`` over the request's session."""
    return ReviewSubmissionService(db)
