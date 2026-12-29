"""What everybody submitted for the items of a reviewer's list (repository layer; design D3, D6).

Who may see an answer is decided before anything is asked here, and only submitted ones are ever
read. ``service/review_list_answers.py`` alone may use this file
(``tests/lint/test_review_list_readers.py``). Every slot is found by a whole key, so no statement
takes longer in a larger run.
"""

import uuid
from collections.abc import AsyncGenerator, Collection, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from itertools import batched

from sqlalchemy import Text, cast, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
)
from app.modules.task.repository.review_viewers import listed_slots, of_submission

__all__ = ["ReviewListAnswerRepository", "StoredAnswer", "SubmittedSlot"]

_SLOTS_PER_STATEMENT = 1_000
_ANSWERS_AT_ONCE = 4
"""How many answers are held as text at a time; one takes up to 5 MiB."""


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


@dataclass(frozen=True, slots=True)
class StoredAnswer:
    """The submitted answer of a slot, as the JSON text it is stored as.

    Decoded it takes many times as much memory, so whoever reads it does that one at a time.
    """

    slot_id: uuid.UUID
    text: str = field(repr=False)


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

    async def submitted_answers(
        self, slot_ids: Collection[uuid.UUID]
    ) -> AsyncGenerator[Sequence[StoredAnswer]]:
        """Yield the submitted answers of some slots, a few at a time and in the order of the list.

        They are sent as they are asked for, so whoever stops early has not read the rest.

        Args:
            slot_ids: The slots. One that nobody submitted or that was excluded is left out.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        for some in batched(slot_ids, _SLOTS_PER_STATEMENT):
            # Put in order before any answer is looked up: sorting them would hold them all. The
            # limit says nothing more, but it keeps both databases from turning that around.
            listed = (
                listed_slots()
                .add_columns(slot.task_run_id.label("run_id"))
                .where(slot.id.in_(some))
                .order_by("place", slot.slot_no)
                .limit(len(some))
                .subquery("listed")
            )
            answer = (
                select(cast(AnnotationRecord.answer_payload, Text))
                .where(
                    AnnotationRecord.run_id == listed.c.run_id,
                    AnnotationRecord.assignment_id == listed.c.id,
                    AnnotationRecord.status == "submitted",
                    # As in ``review_units``: SQLite needs it to use the index.
                    AnnotationRecord.status != "abandoned",
                )
                .correlate(listed)
                .scalar_subquery()
            )
            found = await self._session.stream(
                select(listed.c.id, answer).execution_options(yield_per=_ANSWERS_AT_ONCE)
            )
            try:
                async for rows in found.partitions():
                    yield [StoredAnswer(slot_id, text) for slot_id, text in rows if text]
            finally:
                await found.close()
