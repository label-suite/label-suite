"""Finding the next item somebody has to annotate (repository layer; B1, B5).

It is the first one after a place in the run's list that is his and not submitted, and from the
start once there is none. Most of the time that is close by, so the places right after are looked at
first; only without one there his whole share is, which costs more the larger it is.

Nothing here may depend on what PostgreSQL knows of the run: for a while it takes a new one to be
almost empty, and goes through the whole run for every slot if it is given the choice. So whatever
is asked for a place or a slot is looked up by a whole key, as a query of its own and never as a
join, and nothing is found by ``EXISTS``, of which it would make one. Only the caller's own slots
are looked at one by one: how long it takes does not tell what the others did (Hard Rule 6).
"""

import uuid

from sqlalchemy import Integer, ScalarSelect, Select, case, func, literal_column, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.task.annotator_work_rules import ShareKey
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunItem,
)
from app.modules.task.repository.annotator_share import held_slots
from app.modules.task.repository.review_units import has_no_exclusion

__all__ = ["NEARBY", "NextItemRepository"]

NEARBY = 500
"""How many places are looked at first: about ten of them are his when fifty people share a run."""


def _submission() -> ScalarSelect[uuid.UUID]:
    """Return the submitted record of a slot, ``NULL`` without one; a saved draft is none."""
    slot, record = TaskAnnotationAssignment, AnnotationRecord
    return (
        select(record.id)
        .where(
            record.run_id == slot.task_run_id,
            record.assignment_id == slot.id,
            record.status == constant("submitted"),
            # SQLite needs it to use the index, which leaves abandoned ones out.
            record.status != constant("abandoned"),
        )
        .correlate(slot)
        .scalar_subquery()
    )


def _nearby(share: ShareKey, here: int) -> Select[uuid.UUID]:
    """Select the first item of the share that is left at one of the ``NEARBY`` places after."""
    slot, listed = TaskAnnotationAssignment, TaskRunItem
    # Both columns of the key together, in the comparison and in the order: that is what makes
    # PostgreSQL take the index with the position in it, without statistics as well. How many places
    # there are is a number in the statement and no bound value: for a plan it keeps, PostgreSQL
    # would not know that a range or a limit is narrow, and would go through the whole list.
    place = (listed.task_run_id, listed.list_position)
    places = (
        select(*place, listed.dataset_item_id)
        .where(tuple_(*place) > (share.run_id, here))
        .order_by(*place)
        .limit(literal_column(str(NEARBY), Integer))
        .subquery("places")
    )
    own = (
        select(slot.id)
        .where(
            slot.task_run_id == places.c.task_run_id,
            slot.dataset_item_id == places.c.dataset_item_id,
            slot.assignee_membership_id == share.membership_id,
            has_no_exclusion(slot.id.expression),
            _submission().is_(None),
        )
        .limit(1)
        .correlate(places)
        .scalar_subquery()
    )
    return (
        select(places.c.dataset_item_id)
        # Behind the end of this list comes that of another run.
        .where(places.c.task_run_id == share.run_id, own.is_not(None))
        .order_by(places.c.task_run_id, places.c.list_position)
        .limit(literal_column("1", Integer))
    )


def _anywhere(share: ShareKey, here: int, after_item: uuid.UUID) -> Select[uuid.UUID]:
    """Select the first item left in the whole share, after ``here`` or else from the start.

    It is never ``after_item``, which may have been taken back by now.
    """
    slot, listed = TaskAnnotationAssignment, TaskRunItem
    left = (
        select(slot.dataset_item_id)
        .where(
            *held_slots([share]),
            slot.dataset_item_id != after_item,
            has_no_exclusion(slot.id.expression),
            _submission().is_(None),
        )
        .subquery("left_over")
    )
    # An item is in one run of a cycle at most, so the cycle and the item find its place.
    cycle = select(TaskRun.task_run_cycle_id).where(TaskRun.id == share.run_id)
    position = (
        select(listed.list_position)
        .where(
            listed.task_run_cycle_id == cycle.scalar_subquery(),
            listed.dataset_item_id == left.c.dataset_item_id,
        )
        .correlate(left)
        .scalar_subquery()
    )
    placed = select(left.c.dataset_item_id, position.label("place")).subquery("placed")
    return (
        select(placed.c.dataset_item_id)
        .order_by(case((placed.c.place > here, 0), else_=1), placed.c.place)
        .limit(1)
    )


class NextItemRepository:
    """Finds one annotator's next item; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def next_unsubmitted(self, share: ShareKey, after_item: uuid.UUID) -> uuid.UUID | None:
        """Return the next item of a share that is not submitted, in list order.

        It goes on after ``after_item`` and then from the start, in two ``SELECT`` however long the
        list is. A saved draft is not submitted. ``after_item`` itself is never the answer.

        Args:
            share: The share.
            after_item: The item to go on after; it is in the share.

        Returns:
            The item, or ``None`` when all others are submitted.

        Raises:
            sqlalchemy.exc.NoResultFound: ``after_item`` is not in the run; a programming error.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        listed = TaskRunItem
        # Through a function: the other keys begin with the run, and PostgreSQL may take one.
        in_the_run = func.coalesce(listed.task_run_id, listed.task_run_id) == share.run_id
        where = select(listed.list_position).where(listed.dataset_item_id == after_item, in_the_run)
        here = (await self._session.execute(where)).scalar_one()
        # The second one is only looked for when the first one finds nothing.
        return await self._session.scalar(
            select(
                func.coalesce(
                    _nearby(share, here).scalar_subquery(),
                    _anywhere(share, here, after_item).scalar_subquery(),
                )
            )
        )
