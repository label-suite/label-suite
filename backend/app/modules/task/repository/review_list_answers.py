"""What everybody submitted for the items of a reviewer's list (repository layer; design D3, D6).

Who may see an answer is decided before anything is asked here, and only submitted ones are ever
read. ``service/review_list_answers.py`` alone may use this file
(``tests/lint/test_review_list_readers.py``). Every slot is found by a whole key, so no statement
takes longer in a larger run.
"""

import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
)
from app.modules.task.repository.review_viewers import of_submission

__all__ = ["ReviewListAnswerRepository", "SubmittedSlot"]


@dataclass(frozen=True, slots=True)
class SubmittedSlot:
    """A slot somebody submitted, without anything of the answer.

    Attributes:
        slot_id: The slot.
        item_id: Its item.
        membership_id: The annotator's membership.
        user_id: His account.
        submitted_at: When he submitted it for the first time.
    """

    slot_id: uuid.UUID
    item_id: uuid.UUID
    membership_id: uuid.UUID
    user_id: uuid.UUID
    submitted_at: datetime


class ReviewListAnswerRepository:
    """Reads submitted answers; never commits.

    Args:
        session: The caller's async session.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def slots(
        self, run_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> list[SubmittedSlot]:
        """Return the submitted slots of some items that were not excluded, each item's in order.

        Args:
            run_id: The run.
            item_ids: The items, at most a page of them.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot, member = TaskAnnotationAssignment, TaskMembership
        rows = await self._session.execute(
            select(
                slot.id,
                slot.dataset_item_id,
                member.id,
                member.user_id,
                of_submission(AnnotationRecord.submitted_at),
            )
            .select_from(slot)
            .outerjoin(member, member.id == of_submission(AnnotationRecord.author_membership_id))
            .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
            .where(
                slot.task_run_id == run_id,
                slot.dataset_item_id.in_(item_ids),
                member.id.is_not(None),
                TaskAnnotationExclusion.id.is_(None),
            )
            .order_by(slot.dataset_item_id, slot.slot_no)
        )
        # Whoever submitted has a time (``submitted_has_time``).
        return [
            SubmittedSlot(slot_id, item_id, membership_id, user_id, submitted_at)
            for slot_id, item_id, membership_id, user_id, submitted_at in rows
            if submitted_at is not None
        ]
