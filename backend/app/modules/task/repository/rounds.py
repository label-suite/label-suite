"""Reads of a task's publication cycles and trial rounds (repository layer; B1, B4, B5).

``current_cycle`` is the one reader of the task's current cycle and its latest round: the
task header, the settings and the overview all go through it, so they never name different
rounds. It follows ``task.current_run_cycle_id`` and compares the cycle's task as well,
because the foreign key alone does not say whose cycle it is. Nothing here commits or reads
an item, a seed or a revision note (Hard Rule 6).
"""

import uuid
from dataclasses import dataclass

from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import Task, TaskRunCycle, TaskTrialRound

__all__ = ["CurrentCycle", "LatestRound", "TrialRoundRepository"]


@dataclass(frozen=True)
class LatestRound:
    """The latest trial round of a cycle.

    Attributes:
        round_no: Its number within the cycle, from 1.
        item_count: How many items it drew.
    """

    round_no: int
    item_count: int


@dataclass(frozen=True)
class CurrentCycle:
    """The publication cycle a task points at.

    Attributes:
        id: The cycle.
        cycle_no: Its number within the task, from 1.
        latest_round: Its latest trial round, or ``None`` when it has none.
    """

    id: uuid.UUID
    cycle_no: int
    latest_round: LatestRound | None


class TrialRoundRepository:
    """Reads publication cycles and trial rounds; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def current_cycle(self, task_id: uuid.UUID) -> CurrentCycle | None:
        """Return the task's current cycle with its latest round, in one ``SELECT``.

        Args:
            task_id: The task.

        Returns:
            The cycle, or ``None`` before the first publication and after the task went
            back to draft. A completed task keeps its last cycle.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        row = (
            await self._session.execute(
                select(
                    TaskRunCycle.id,
                    TaskRunCycle.cycle_no,
                    TaskTrialRound.round_no,
                    TaskTrialRound.sampling_value,
                )
                .join(
                    Task,
                    and_(
                        Task.current_run_cycle_id == TaskRunCycle.id,
                        Task.id == TaskRunCycle.task_id,
                    ),
                )
                .outerjoin(TaskTrialRound, TaskTrialRound.task_run_cycle_id == TaskRunCycle.id)
                .where(Task.id == task_id)
                .order_by(TaskTrialRound.round_no.desc())
                .limit(1)
            )
        ).first()
        if row is None:
            return None
        latest = (
            None
            if row.round_no is None
            else LatestRound(round_no=row.round_no, item_count=row.sampling_value)
        )
        return CurrentCycle(id=row.id, cycle_no=row.cycle_no, latest_round=latest)
