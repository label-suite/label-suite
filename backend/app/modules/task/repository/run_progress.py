"""Counting one run's slots and ending rounds and cycles (repository layer; B1, B4, B5).

``slot_counts`` reads only whether a slot is excluded, has a submitted record and has a holder:
no answer, item or person leaves it (Hard Rule 6). ``end_round`` and ``close_cycle`` only change
a row that is still open: under the task's lock that always holds, so a caller treats ``False``
as a fault. Nothing here commits.
"""

import typing
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import CursorResult, and_, case, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRunCycle,
    TaskTrialRound,
)

__all__ = ["RunProgressRepository", "SlotCounts"]


@dataclass(frozen=True, slots=True)
class SlotCounts:
    """A run's slots, each in exactly one number; excluded ones are in none.

    Attributes:
        unassigned: Nobody holds it and nobody submitted it.
        unsubmitted: Somebody holds it and has not submitted it.
        submitted: It was submitted, whoever holds it now.
    """

    unassigned: int
    unsubmitted: int
    submitted: int


def _changed(result: object) -> bool:
    return int(typing.cast("CursorResult[Any]", result).rowcount) == 1


class RunProgressRepository:
    """Reads how far a run is and ends rounds and cycles; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def slot_counts(self, task_id: uuid.UUID, run_id: uuid.UUID) -> SlotCounts | None:
        """Count the run's slots by state, in one ``SELECT``.

        The states are told apart in the order of spec 03-03 §未指派的標記作業 第 11 條: excluded,
        submitted, unassigned, not submitted. A slot has at most one exclusion and at most one
        submitted record, so it is one row.

        The record is looked up by the slot. A database without statistics of the run would
        otherwise go through all records of the task or of the run for every slot: therefore the
        task is not compared, and the run of the slot is taken through a function, or PostgreSQL
        would replace it by ``run_id`` and leave the slot out of the look-up. That the record is
        not abandoned follows, and is said because the index of a slot's record asks for it.

        Args:
            task_id: The task.
            run_id: A run of the task.

        Returns:
            The counts, or ``None`` when the run has no slot at all, which a published run
            always has: then nothing can be said about it.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        state = case(
            (TaskAnnotationExclusion.id.is_not(None), "excluded"),
            (AnnotationRecord.id.is_not(None), "submitted"),
            (slot.assignee_membership_id.is_(None), "unassigned"),
            else_="unsubmitted",
        ).label("slot_state")
        rows = await self._session.execute(
            select(state, func.count())
            .select_from(slot)
            .outerjoin(TaskAnnotationExclusion, TaskAnnotationExclusion.assignment_id == slot.id)
            .outerjoin(
                AnnotationRecord,
                and_(
                    AnnotationRecord.run_id == func.coalesce(slot.task_run_id, slot.task_run_id),
                    AnnotationRecord.assignment_id == slot.id,
                    AnnotationRecord.status == constant("submitted"),
                    AnnotationRecord.status != constant("abandoned"),
                ),
            )
            .where(slot.task_id == task_id, slot.task_run_id == run_id)
            # By name: PostgreSQL takes two CASEs with bound values for different expressions.
            .group_by("slot_state")
        )
        counts = {str(name): count for name, count in rows}
        if not counts:
            return None
        return SlotCounts(
            unassigned=counts.get("unassigned", 0),
            unsubmitted=counts.get("unsubmitted", 0),
            submitted=counts.get("submitted", 0),
        )

    async def numbers_of(self, round_id: uuid.UUID) -> tuple[int, int] | None:
        """Return the number of the round's cycle and its own number, or ``None``.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        row = (
            await self._session.execute(
                select(TaskRunCycle.cycle_no, TaskTrialRound.round_no)
                .join(TaskRunCycle, TaskRunCycle.id == TaskTrialRound.task_run_cycle_id)
                .where(TaskTrialRound.id == round_id)
            )
        ).one_or_none()
        return None if row is None else (row.cycle_no, row.round_no)

    async def end_round(self, round_id: uuid.UUID, now: datetime) -> bool:
        """Record that the round ended at ``now`` when it had not ended yet.

        Returns:
            Whether the row was changed.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(TaskTrialRound)
            .where(TaskTrialRound.id == round_id, TaskTrialRound.completed_at.is_(None))
            .values(completed_at=now)
            .execution_options(synchronize_session=False)
        )
        return _changed(result)

    async def close_cycle(
        self, cycle_id: uuid.UUID, close_reason: str, note: str, now: datetime
    ) -> bool:
        """Close the cycle at ``now`` when it is still open.

        Args:
            cycle_id: The cycle.
            close_reason: One of ``CYCLE_CLOSE_REASONS``.
            note: Why the task went back to draft; empty when none was given or it completed.
            now: The closing time.

        Returns:
            Whether the row was changed.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            update(TaskRunCycle)
            .where(TaskRunCycle.id == cycle_id, TaskRunCycle.closed_at.is_(None))
            .values(closed_at=now, close_reason=close_reason, rejection_reason=note)
            .execution_options(synchronize_session=False)
        )
        return _changed(result)
