"""What everybody submitted for the items of a reviewer's list; the only way to it.

Specs 04-01 §審核員的處理狀況與逐列統計; reviewer-list-rows system-design §誰看得到答案. Whoever
calls this has decided which items may be shown; nothing here asks who is looking.
"""

import uuid
from collections.abc import Collection

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.repository.review_list_answers import (
    ReviewListAnswerRepository,
    SubmittedSlot,
)

__all__ = ["ReviewAnswerReader", "SubmittedSlot"]


class ReviewAnswerReader:
    """Reads what was submitted, in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._answers = ReviewListAnswerRepository(db)

    async def slots(
        self, run_id: uuid.UUID, item_ids: Collection[uuid.UUID]
    ) -> list[SubmittedSlot]:
        """Return who submitted each item and when, without anything of an answer.

        Raises:
            Exception: Whatever the read raises, unchanged.
        """
        return await self._answers.slots(run_id, item_ids)
