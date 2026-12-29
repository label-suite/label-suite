"""Reads of a task's publication cycles and trial rounds (repository layer; B1, B4, B5).

``current_cycle`` is the one reader of the task's current cycle and its latest round: the
task header, the settings, the overview and the publication all go through it, so they never
name different rounds. It follows ``task.current_run_cycle_id`` and compares the cycle's
task as well, because the foreign key alone does not say whose cycle it is. ``rounds`` reads
every round with how its cycle ended, the result stored for it and what its publication froze,
in one statement. Nothing here commits or gives out an item, a seed or a revision note; the
stored result names algorithms and reasons, so a caller passes on only what it judges from it
(Hard Rule 6).
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import constant
from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskConfigVersion,
    TaskMembership,
    TaskRun,
    TaskRunCycle,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)

__all__ = [
    "CurrentCycle",
    "CycleRow",
    "LatestRound",
    "TrialRoundRepository",
    "TrialRoundRow",
    "read_current_cycle",
    "read_task_status",
]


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
class CycleRow:
    """One publication cycle and how it ended.

    Attributes:
        cycle_no: Its number within the task.
        closed_at: When it was closed; ``None`` while it is open.
        close_reason: One of ``CYCLE_CLOSE_REASONS``; ``None`` while it is open.
        rejection_reason: Why the task went back to draft; empty when no reason was given or
            it did not.
    """

    cycle_no: int
    closed_at: datetime | None
    close_reason: str | None
    rejection_reason: str


@dataclass(frozen=True)
class TrialRoundRow:
    """One trial round of any of a task's cycles.

    Attributes:
        cycle: Its cycle.
        round_no: Its number within the cycle.
        item_count: How many items it drew.
        annotators_per_item: How many annotators each item was assigned to.
        completed_at: When it ended; ``None`` while it is being annotated.
        iaa_status: Its stored computation status.
        result: Its stored ``result_payload``; ``None`` without one.
        output_types: The output types its cycle froze, in the settings' order.
        targets: The metric and the threshold of each output type its publication froze.
    """

    cycle: CycleRow
    round_no: int
    item_count: int
    annotators_per_item: int
    completed_at: datetime | None
    iaa_status: str
    result: Mapping[str, Any] | None
    output_types: Sequence[str]
    targets: Mapping[str, Any]


def read_current_cycle(session: Session, task_id: uuid.UUID) -> CurrentCycle | None:
    """Return the task's current cycle with its latest round, in one ``SELECT``.

    Args:
        session: The caller's sync session.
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
            official.c.run_type == constant("official_run"),
        )
        .scalar_subquery()
    )
    row = (
        session.execute(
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


def read_task_status(session: Session, task_id: uuid.UUID) -> str:
    """Return the stored status of a task that exists, which says what of a cycle is running.

    Raises:
        sqlalchemy.exc.NoResultFound: There is no such task.
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    return session.execute(select(Task.status).where(Task.id == task_id)).scalar_one()


class TrialRoundRepository:
    """Reads publication cycles and trial rounds; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def current_cycle(self, task_id: uuid.UUID) -> CurrentCycle | None:
        """Return the task's current cycle, as ``read_current_cycle`` does.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return await self._session.run_sync(read_current_cycle, task_id)

    async def submitter_count(self, run_id: uuid.UUID) -> int:
        """Return how many people submitted something in the run; it reads no answer.

        Accounts count, not memberships: whoever was removed and joined again is one person,
        and whoever was deactivated since still submitted.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self._session.scalar(
            select(func.count(TaskMembership.user_id.distinct()))
            .join(AnnotationRecord, AnnotationRecord.author_membership_id == TaskMembership.id)
            .where(
                AnnotationRecord.run_id == run_id, AnnotationRecord.status == constant("submitted")
            )
        )
        return found or 0

    async def rounds(self, task_id: uuid.UUID) -> list[TrialRoundRow]:
        """Return every trial round of the task, by cycle and then by round.

        A cycle is opened by publishing its first round, so the rows name every cycle.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        result = await self._session.execute(
            select(
                TaskRunCycle.cycle_no,
                TaskRunCycle.closed_at,
                TaskRunCycle.close_reason,
                TaskRunCycle.rejection_reason,
                TaskConfigVersion.config_payload["outputs"].label("output_types"),
                TaskTrialRound.round_no,
                TaskTrialRound.sampling_value,
                TaskSampleSnapshot.min_annotators,
                TaskSampleSnapshot.target_agreement_overrides,
                TaskTrialRound.completed_at,
                TaskTrialRound.iaa_computation_status,
                TaskTrialIaaResult.result_payload,
            )
            .join(TaskRunCycle, TaskRunCycle.id == TaskTrialRound.task_run_cycle_id)
            .join(TaskConfigVersion, TaskConfigVersion.id == TaskRunCycle.config_version_id)
            .join(TaskRun, TaskRun.trial_round_id == TaskTrialRound.id)
            .join(TaskSampleSnapshot, TaskSampleSnapshot.id == TaskRun.sample_snapshot_id)
            .outerjoin(TaskTrialIaaResult, TaskTrialIaaResult.trial_round_id == TaskTrialRound.id)
            .where(TaskTrialRound.task_id == task_id)
            .order_by(TaskRunCycle.cycle_no, TaskTrialRound.round_no)
        )
        return [
            TrialRoundRow(
                cycle=CycleRow(
                    cycle_no=row.cycle_no,
                    closed_at=row.closed_at,
                    close_reason=row.close_reason,
                    rejection_reason=row.rejection_reason,
                ),
                round_no=row.round_no,
                item_count=row.sampling_value,
                annotators_per_item=row.min_annotators,
                completed_at=row.completed_at,
                iaa_status=row.iaa_computation_status,
                result=row.result_payload,
                output_types=row.output_types,
                targets=row.target_agreement_overrides,
            )
            for row in result
        ]
