"""The answers a round's agreement is computed from (iaa-computing design §讀作答).

Only what annotators submitted themselves, page by page. Whether someone is still a member does not
matter. No review, arbitration, split or protected table is joined, and no source text is read
(Hard Rule 6). Nothing here judges whether an answer counts.
"""

import uuid
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import Text, and_, cast, select
from sqlalchemy.orm import Session

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskMembership,
    TaskRunItem,
)

__all__ = ["ITEMS_PER_PAGE", "IaaAnswerPage", "IaaAnswerRepository", "IaaAnswerRow"]

ITEMS_PER_PAGE = 100
"""How many items are read at a time; only their answers stand in memory."""


@dataclass(frozen=True, slots=True)
class IaaAnswerRow:
    """One submitted answer.

    Attributes:
        position: The place of its item in the round's list.
        item_id: The item it answers.
        user_id: The account of whoever submitted it, whichever membership that was.
        submitted_at: When it was submitted first.
        record_id: The record.
        version: Its version.
        answer: The whole answer, as the JSON text it is stored as. Decoded, a page takes many
            times as much memory.
    """

    position: int
    item_id: uuid.UUID
    user_id: uuid.UUID
    submitted_at: datetime
    record_id: uuid.UUID
    version: int
    answer: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class IaaAnswerPage:
    """The answers to some items in a row.

    Attributes:
        last: The place in the round's list of the last item looked at, to go on after;
            ``None`` when there are no more items.
        rows: The answers, in no order within the page.
    """

    last: int | None
    rows: tuple[IaaAnswerRow, ...] = field(repr=False)


class IaaAnswerRepository:
    """Reads submitted answers; never commits.

    Args:
        session: The worker's sync session.
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def answer_page(
        self, run_id: uuid.UUID, after: int, items: int = ITEMS_PER_PAGE
    ) -> IaaAnswerPage:
        """Return the submitted answers to the next items of a run, in one ``SELECT``.

        An item nobody answered is passed over and counts for the page. The outer joins make
        either database start from the items of the page and look up the rest one by one; that a
        record is not abandoned follows from being submitted and is said because the index of
        the records is only used then.

        Args:
            run_id: The dry run.
            after: The place after which to go on, 0 to begin.
            items: How many items.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot, record, excluded = TaskAnnotationAssignment, AnnotationRecord, TaskAnnotationExclusion
        page = (
            select(TaskRunItem.task_run_id, TaskRunItem.dataset_item_id, TaskRunItem.list_position)
            .where(TaskRunItem.task_run_id == run_id, TaskRunItem.list_position > after)
            .order_by(TaskRunItem.list_position)
            .limit(items)
            .subquery("page")
        )
        found = self._session.execute(
            select(
                page.c.list_position,
                page.c.dataset_item_id,
                TaskMembership.user_id,
                record.submitted_at,
                record.id,
                record.version,
                cast(record.answer_payload, Text),
            )
            .select_from(page)
            .outerjoin(
                slot,
                and_(
                    slot.task_run_id == page.c.task_run_id,
                    slot.dataset_item_id == page.c.dataset_item_id,
                ),
            )
            .outerjoin(excluded, excluded.assignment_id == slot.id)
            .outerjoin(
                record,
                and_(
                    record.run_id == slot.task_run_id,
                    record.assignment_id == slot.id,
                    record.status != constant("abandoned"),
                    record.status == constant("submitted"),
                    excluded.id.is_(None),
                ),
            )
            .outerjoin(TaskMembership, TaskMembership.id == record.author_membership_id)
        ).all()
        rows = tuple(IaaAnswerRow(*row) for row in found if row[4] is not None)
        return IaaAnswerPage(max((place for place, *_ in found), default=None), rows)
