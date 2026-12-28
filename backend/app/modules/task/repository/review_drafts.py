"""The decisions a reviewer has not sent yet (repository layer; annotation-review-assignment D8).

They are for that reviewer alone, and this is the only file that may import their model
(``tests/lint/test_review_draft_access.py``). Every method asks for one reviewer's membership, so
nobody can read or change another's. Nothing commits: the caller owns the transaction.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.repository.review_hand_out import BATCH

__all__ = ["DraftRow", "ReviewDraftRepository"]


@dataclass(frozen=True, slots=True)
class DraftRow:
    """One reviewer's valid draft on a unit.

    Attributes:
        id: The draft.
        version: How often it was written.
        decision_payload: The decisions (``decision_payload.build``).
    """

    id: uuid.UUID
    version: int
    decision_payload: Mapping[str, Any] = field(repr=False)


class ReviewDraftRepository:
    """Reads and writes ``annotation_review_draft``; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find(
        self, reviewer_membership_id: uuid.UUID, assignment_id: uuid.UUID
    ) -> DraftRow | None:
        """Return the reviewer's draft on a unit; one that ended is as none.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        draft = AnnotationReviewDraft
        row = (
            await self._session.execute(
                select(draft.id, draft.version, draft.decision_payload).where(
                    draft.assignment_id == assignment_id,
                    draft.reviewer_membership_id == reviewer_membership_id,
                    draft.invalidated_at.is_(None),
                )
            )
        ).one_or_none()
        return None if row is None else DraftRow(*row)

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
