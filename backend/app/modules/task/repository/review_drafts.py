"""The decisions a reviewer has not sent yet (repository layer; annotation-review-assignment D8).

They are for that reviewer alone, and this is the only file that may import their model
(``tests/lint/test_review_draft_access.py``). Reading
and saving them comes with #1228, always for one reviewer's membership. Nothing here returns what
is in a draft, and nothing commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.repository.review_hand_out import BATCH

__all__ = ["ReviewDraftRepository"]


class ReviewDraftRepository:
    """Writes ``annotation_review_draft``; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def invalidate(
        self,
        reviewer_membership_id: uuid.UUID,
        assignment_ids: Sequence[uuid.UUID],
        at: datetime,
    ) -> None:
        """End the reviewer's drafts on these units, which the caller holds the locks of.

        The rows stay, and nothing can read them any more.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        draft = AnnotationReviewDraft
        for start in range(0, len(assignment_ids), BATCH):
            await self._session.execute(
                update(draft)
                .where(
                    draft.assignment_id.in_(assignment_ids[start : start + BATCH]),
                    draft.reviewer_membership_id == reviewer_membership_id,
                    draft.invalidated_at.is_(None),
                )
                .values(invalidated_at=at)
                .execution_options(synchronize_session=False)
            )
