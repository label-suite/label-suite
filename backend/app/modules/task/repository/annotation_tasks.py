"""Which tasks somebody can work on, and which run each stage shows (repository layer; B1, B5).

The list to pick from and one task are the same statement with other conditions, so they never
disagree on what can be seen. A row is one effective membership (``active_membership``) in a task
that was published at least once. What was published last decides: the settings and the dataset
are the ones its latest cycle froze, also after the task went back to draft. The runs are those
of ``TrialRoundRepository.current_cycle``: the latest round of the current cycle and its official
run, whether they are still in progress or not. Nothing here reads an item, a count or a seed.
"""

import uuid
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from typing import Any

from sqlalchemy import Select, and_, case, exists, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.core.permissions import TaskRole
from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskMembership,
    TaskRun,
    TaskRunCycle,
    TaskTrialRound,
)
from app.modules.task.repository.memberships import active_membership
from app.modules.task.statuses import TaskStatus
from app.modules.task.work_states import RunType

__all__ = ["AnnotationTaskPage", "AnnotationTaskRepository", "AnnotationTaskRow"]

_IN_PROGRESS: Mapping[RunType, TaskStatus] = {
    "dry_run": "dry_run_in_progress",
    "official_run": "official_run_in_progress",
}
"""The task's status while a stage is in progress."""


@dataclass(frozen=True)
class AnnotationTaskRow:
    """A task as one membership of it can work on it.

    Attributes:
        task_id: The task.
        name: Its name.
        status: Its stored status.
        membership_id: The caller's membership.
        role: The task role of that membership.
        settings: The configuration frozen by the latest cycle; only its output types when the
            row is one of a page.
        config_version_id: The configuration version frozen by the latest cycle.
        dataset_version_id: The dataset version frozen by the latest cycle.
        cycle_no: The number of the latest cycle.
        is_current: Whether that cycle is the task's current one; not after going back to draft.
        round_no: The latest round of the current cycle, or ``None`` without a current cycle.
        dry_run_id: That round's run.
        official_run_id: The current cycle's official run, or ``None`` before it starts.
    """

    task_id: uuid.UUID
    name: str
    status: str
    membership_id: uuid.UUID
    role: str
    settings: Mapping[str, Any]
    config_version_id: uuid.UUID
    dataset_version_id: uuid.UUID
    cycle_no: int
    is_current: bool
    round_no: int | None
    dry_run_id: uuid.UUID | None
    official_run_id: uuid.UUID | None

    def run_id(self, run_type: RunType) -> uuid.UUID | None:
        """Return the run a stage shows, or ``None`` when it has none in the current cycle."""
        return self.dry_run_id if run_type == "dry_run" else self.official_run_id

    def numbers(self, run_type: RunType) -> tuple[int | None, int | None]:
        """Return the cycle and the round of the run a stage shows; neither when it has none.

        They are read in the same statement as the run, so they are always its own. With the stage
        they tell the runs of a task apart: cycles are numbered within the task and rounds within
        the cycle, neither is used twice, and a round has one run. The official run has no round.
        """
        if self.run_id(run_type) is None:
            return None, None
        return self.cycle_no, self.round_no if run_type == "dry_run" else None

    def is_running(self, run_type: RunType) -> bool:
        """Return whether the run a stage shows is in progress.

        It says the same as ``running_run``, which the annotators' reads must not import because
        it comes with the totals of the whole task (``test_run_in_progress.py``).
        """
        return self.status == _IN_PROGRESS[run_type] and self.run_id(run_type) is not None


@dataclass(frozen=True)
class AnnotationTaskPage:
    """One page of rows and how many there are."""

    rows: tuple[AnnotationTaskRow, ...]
    total: int


def _workable(columns: Select[Any], user_id: uuid.UUID, roles: Collection[TaskRole]) -> Select[Any]:
    """Join a membership to its task and the task's latest cycle, for effective roles only."""
    cycles = TaskRunCycle.__table__.alias("cycles")
    latest = (
        select(func.max(cycles.c.cycle_no))
        .where(cycles.c.task_id == Task.id)
        .correlate(Task)
        .scalar_subquery()
    )
    return (
        columns.select_from(TaskMembership)
        .join(Task, Task.id == TaskMembership.task_id)
        .join(TaskRunCycle, and_(TaskRunCycle.task_id == Task.id, TaskRunCycle.cycle_no == latest))
        .where(active_membership(user_id), TaskMembership.task_role.in_(sorted(roles)))
    )


def _rows(user_id: uuid.UUID, roles: Collection[TaskRole], *, whole_settings: bool) -> Select[Any]:
    """Return the statement both reads share."""
    rounds = TaskTrialRound.__table__.alias("rounds")
    latest_round = (
        select(func.max(rounds.c.round_no))
        .where(rounds.c.task_run_cycle_id == TaskRunCycle.id)
        .correlate(TaskRunCycle)
        .scalar_subquery()
    )
    official = TaskRun.__table__.alias("official")
    official_run = (
        select(official.c.id)
        .where(
            official.c.task_run_cycle_id == Task.current_run_cycle_id,
            official.c.run_type == constant("official_run"),
        )
        .correlate(Task)
        .scalar_subquery()
    )
    settings: Any = TaskConfigVersion.config_payload
    return (
        _workable(
            select(
                Task.id,
                Task.name,
                Task.status,
                TaskMembership.id,
                TaskMembership.task_role,
                (settings if whole_settings else settings["outputs"]).label("settings"),
                TaskRunCycle.config_version_id,
                TaskRunCycle.dataset_version_id,
                TaskRunCycle.cycle_no,
                Task.current_run_cycle_id,
                TaskTrialRound.round_no,
                TaskRun.id,
                official_run,
            ),
            user_id,
            roles,
        )
        .join(TaskConfigVersion, TaskConfigVersion.id == TaskRunCycle.config_version_id)
        .outerjoin(
            TaskTrialRound,
            and_(
                TaskRunCycle.id == Task.current_run_cycle_id,
                TaskTrialRound.task_run_cycle_id == TaskRunCycle.id,
                TaskTrialRound.round_no == latest_round,
            ),
        )
        .outerjoin(TaskRun, TaskRun.trial_round_id == TaskTrialRound.id)
    )


def _row(values: Any, *, whole_settings: bool) -> AnnotationTaskRow:
    (
        task_id,
        name,
        status,
        member,
        role,
        settings,
        config,
        version,
        cycle,
        current,
        no,
        dry,
        official,
    ) = values
    return AnnotationTaskRow(
        task_id=task_id,
        name=name,
        status=status,
        membership_id=member,
        role=role,
        settings=settings if whole_settings else {"outputs": settings},
        config_version_id=config,
        dataset_version_id=version,
        cycle_no=cycle,
        is_current=current is not None,
        round_no=no,
        dry_run_id=dry,
        official_run_id=official,
    )


class AnnotationTaskRepository:
    """Reads tasks as their annotators and reviewers see them; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def page(
        self, user_id: uuid.UUID, roles: Collection[TaskRole], limit: int, offset: int
    ) -> AnnotationTaskPage:
        """Return one page of the user's roles in the tasks they can work on, and the total.

        The task changed last comes first, then the higher ID; two roles in one task stand
        together, the annotator first.

        Args:
            user_id: The account.
            roles: Only these task roles; at least one.
            limit: The page size.
            offset: How many rows to skip.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        total = await self._session.scalar(_workable(select(func.count()), user_id, roles))
        if not total:
            return AnnotationTaskPage((), 0)
        found = await self._session.execute(
            _rows(user_id, roles, whole_settings=False)
            .order_by(
                Task.updated_at.desc(),
                Task.id.desc(),
                case((TaskMembership.task_role == "annotator", 0), else_=1),
            )
            .limit(limit)
            .offset(offset)
        )
        return AnnotationTaskPage(tuple(_row(row, whole_settings=False) for row in found), total)

    async def find(
        self, task_id: uuid.UUID, user_id: uuid.UUID, role: TaskRole
    ) -> AnnotationTaskRow | None:
        """Return the task as the user's ``role`` sees it now.

        Returns:
            ``None`` when the task does not exist, is archived or was never published, and when
            the user does not hold the role in it; which of them is not told.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        found = await self._session.execute(
            _rows(user_id, [role], whole_settings=True).where(Task.id == task_id)
        )
        row = found.one_or_none()
        return None if row is None else _row(row, whole_settings=True)

    async def is_published(self, task_id: uuid.UUID) -> bool:
        """Return whether the task was ever published, that is, has any run.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return bool(await self._session.scalar(select(exists().where(TaskRun.task_id == task_id))))
