"""What everybody submitted for the items of a reviewer's list (repository layer; design D3, D6).

Who may see an answer is decided before anything is asked here, and only submitted ones are ever
read. ``service/review_list_answers.py`` alone may use this file
(``tests/lint/test_review_list_readers.py``). Every slot is found by a whole key, so no statement
takes longer in a larger run.
"""

import uuid
from collections.abc import AsyncGenerator, Collection
from dataclasses import dataclass, field
from datetime import datetime
from itertools import batched
from typing import Any

from sqlalchemy import ColumnElement, Select, Text, case, cast, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import InstrumentedAttribute

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
)
from app.modules.task.repository.review_viewers import of_submission
from app.modules.task.repository.search_texts import is_sqlite

__all__ = ["ReviewListAnswerRepository", "StoredAnswer", "SubmittedSlot"]

_ANSWERS_AT_ONCE = 16
_SHORT = 1 << 16
"""The most characters an answer may have to be sent together with others."""
_SHORT_STORED = 1 << 16
"""The most bytes it may take in PostgreSQL's table, where it is compressed. Whatever takes more is
long, which is known without unpacking it."""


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

    @property
    def size(self) -> int:
        """How many bytes it takes in UTF-8."""
        return len(self.text) if self.text.isascii() else len(self.text.encode())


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
        self, run_id: uuid.UUID, slot_ids: Collection[uuid.UUID], most_bytes: int | None = None
    ) -> AsyncGenerator[StoredAnswer]:
        """Yield the submitted answers of some slots one by one, in the order they are given.

        A statement sends some short answers, or a long one alone when it is its turn, and there is
        none any more once ``most_bytes`` were sent: what comes with a statement counts at once,
        also what is yielded later. So at most one long answer, or one statement of short ones,
        comes on top. A cursor would not do, because the driver's adapter asks it for 50 rows at a
        time, which is 250 MiB of the longest answers.

        Args:
            run_id: The run.
            slot_ids: The slots, in the order of the list. One that nobody submitted or that was
                excluded is left out.
            most_bytes: When to ask for no more, or ``None`` to read them all. The long answers
                there is no room for are left out then, and so is everything behind the statement
                that filled it.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        sent_bytes = 0

        def is_full() -> bool:
            return most_bytes is not None and sent_bytes >= most_bytes

        for some in batched(slot_ids, _ANSWERS_AT_ONCE):
            if is_full():
                return
            sent = await self._short_ones(run_id, some)
            sent_bytes += sum(answer.size for answer in sent.values() if answer is not None)
            for slot_id in some:
                if slot_id not in sent:
                    continue
                answer = sent.pop(slot_id)
                if answer is None and not is_full():
                    answer = await self._long_one(run_id, slot_id)
                    sent_bytes += answer.size
                if answer is not None:
                    yield answer

    async def _short_ones(
        self, run_id: uuid.UUID, slot_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, StoredAnswer | None]:
        """Return the answers of some slots; ``None`` stands for one that is long."""
        payload = AnnotationRecord.answer_payload
        text = _text_of(payload)
        is_short: ColumnElement[bool] = func.length(text) <= _SHORT
        if not is_sqlite(self._session):
            # One after the other: the second is not looked at when the first says no.
            fits = func.pg_column_size(payload) <= _SHORT_STORED
            is_short = case((fits, is_short), else_=False)
        found = await self._session.execute(
            _answers(run_id, slot_ids, AnnotationRecord.assignment_id, case((is_short, text)))
        )
        return {
            slot_id: None if answer is None else StoredAnswer(slot_id, answer)
            for slot_id, answer in found
        }

    async def _long_one(self, run_id: uuid.UUID, slot_id: uuid.UUID) -> StoredAnswer:
        """Return one answer, whatever its size.

        Raises:
            sqlalchemy.exc.NoResultFound: It is gone, which cannot be within one snapshot.
        """
        found = await self._session.scalars(
            _answers(run_id, [slot_id], _text_of(AnnotationRecord.answer_payload))
        )
        return StoredAnswer(slot_id, found.one())


def _text_of(payload: InstrumentedAttribute[dict[str, Any]]) -> ColumnElement[str]:
    return cast(payload, Text)


def _answers(run_id: uuid.UUID, slot_ids: Collection[uuid.UUID], *columns: Any) -> Select[Any]:
    """Return the statement of the submitted records of some slots, which were not excluded."""
    slot_id = AnnotationRecord.assignment_id
    is_excluded = exists().where(TaskAnnotationExclusion.assignment_id == slot_id)
    return select(*columns).where(
        slot_id.in_(slot_ids),
        AnnotationRecord.run_id == run_id,
        AnnotationRecord.status == constant("submitted"),
        # As in ``review_units``: SQLite needs it to use the index.
        AnnotationRecord.status != constant("abandoned"),
        ~is_excluded,
    )
