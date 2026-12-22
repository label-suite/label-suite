"""Reads of a task's publication cycles and trial rounds (repository layer; B1, B4, B5).

``current_cycle`` is the one reader of the task's current cycle and its latest round: the
task header, the settings, the overview and the publication all go through it, so they never
name different rounds. It follows ``task.current_run_cycle_id`` and compares the cycle's
task as well, because the foreign key alone does not say whose cycle it is. Nothing here
commits or gives out an item, a seed, a revision note or an agreement value (Hard Rule 6):
of a computed result, ``rounds`` only says whether it holds any value.
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    Task,
    TaskRun,
    TaskRunCycle,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)

__all__ = ["CurrentCycle", "LatestRound", "TrialRoundRepository", "TrialRoundRow"]


@dataclass(frozen=True)
class LatestRound:
    """The latest trial round of a cycle.

    Attributes:
        id: The round.
        run_id: Its dry run.
        round_no: Its number within the cycle, from 1.
        item_count: How many items it drew.
        iaa_status: Its stored computation status: ``pending``, ``done`` or ``failed``.
    """

    id: uuid.UUID
    run_id: uuid.UUID
    round_no: int
    item_count: int
    iaa_status: str


@dataclass(frozen=True)
class CurrentCycle:
    """The publication cycle a task points at.

    Attributes:
        id: The cycle.
        cycle_no: Its number within the task, from 1.
        dataset_version_id: The dataset version it froze.
        used_items: How many items its trial rounds drew.
        latest_round: Its latest trial round, or ``None`` when it has none.
        official_run_id: Its official run, or ``None`` before that starts.
    """

    id: uuid.UUID
    cycle_no: int
    dataset_version_id: uuid.UUID
    used_items: int
    latest_round: LatestRound | None
    official_run_id: uuid.UUID | None


@dataclass(frozen=True)
class TrialRoundRow:
    """One trial round of any of a task's cycles.

    Attributes:
        cycle_no: The number of its cycle.
        round_no: Its number within the cycle.
        item_count: How many items it drew.
        annotators_per_item: How many annotators each item was assigned to.
        completed_at: When it ended; ``None`` while it is being annotated.
        iaa_status: Its stored computation status.
        has_value: Whether its result holds a value for at least one output type.
    """

    cycle_no: int
    round_no: int
    item_count: int
    annotators_per_item: int
    completed_at: datetime | None
    iaa_status: str
    has_value: bool


def _has_value(payload: Mapping[str, Any] | None) -> bool:
    entries = [] if payload is None else payload.get("per_output") or []
    return any(entry.get("status") == "computed" for entry in entries)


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
        drawn = TaskTrialRound.__table__.alias("drawn")
        used = (
            select(func.coalesce(func.sum(drawn.c.sampling_value), 0))
            .where(drawn.c.task_run_cycle_id == TaskRunCycle.id)
            .scalar_subquery()
        )
        official = TaskRun.__table__.alias("official")
        official_run = (
            select(official.c.id)
            .where(
                official.c.task_run_cycle_id == TaskRunCycle.id,
                official.c.run_type == "official_run",
            )
            .scalar_subquery()
        )
        row = (
            await self._session.execute(
                select(
                    TaskRunCycle.id,
                    TaskRunCycle.cycle_no,
                    TaskRunCycle.dataset_version_id,
                    used.label("used_items"),
                    official_run.label("official_run_id"),
                    TaskTrialRound.id.label("round_id"),
                    TaskRun.id.label("run_id"),
                    TaskTrialRound.round_no,
                    TaskTrialRound.sampling_value,
                    TaskTrialRound.iaa_computation_status,
                )
                .join(
                    Task,
                    and_(
                        Task.current_run_cycle_id == TaskRunCycle.id,
                        Task.id == TaskRunCycle.task_id,
                    ),
                )
                .outerjoin(TaskTrialRound, TaskTrialRound.task_run_cycle_id == TaskRunCycle.id)
                .outerjoin(TaskRun, TaskRun.trial_round_id == TaskTrialRound.id)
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
            else LatestRound(
                id=row.round_id,
                run_id=row.run_id,
                round_no=row.round_no,
                item_count=row.sampling_value,
                iaa_status=row.iaa_computation_status,
            )
        )
        return CurrentCycle(
            id=row.id,
            cycle_no=row.cycle_no,
            dataset_version_id=row.dataset_version_id,
            used_items=int(row.used_items),
            latest_round=latest,
            official_run_id=row.official_run_id,
        )

    async def rounds(self, task_id: uuid.UUID) -> list[TrialRoundRow]:
        """Return every trial round of the task, by cycle and then by round.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            select(
                TaskRunCycle.cycle_no,
                TaskTrialRound.round_no,
                TaskTrialRound.sampling_value,
                TaskSampleSnapshot.min_annotators,
                TaskTrialRound.completed_at,
                TaskTrialRound.iaa_computation_status,
                TaskTrialIaaResult.result_payload,
            )
            .join(TaskRunCycle, TaskRunCycle.id == TaskTrialRound.task_run_cycle_id)
            .join(TaskRun, TaskRun.trial_round_id == TaskTrialRound.id)
            .join(TaskSampleSnapshot, TaskSampleSnapshot.id == TaskRun.sample_snapshot_id)
            .outerjoin(TaskTrialIaaResult, TaskTrialIaaResult.trial_round_id == TaskTrialRound.id)
            .where(TaskTrialRound.task_id == task_id)
            .order_by(TaskRunCycle.cycle_no, TaskTrialRound.round_no)
        )
        return [
            TrialRoundRow(
                cycle_no=row.cycle_no,
                round_no=row.round_no,
                item_count=row.sampling_value,
                annotators_per_item=row.min_annotators,
                completed_at=row.completed_at,
                iaa_status=row.iaa_computation_status,
                has_value=_has_value(row.result_payload),
            )
            for row in result
        ]
