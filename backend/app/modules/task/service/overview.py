"""Reading a task's overview (spec 03-03 §概覽; system-design §讀取).

``TaskOverviewService.get`` runs after ``require_permission(task.detail.view)`` has granted
the request. The round numbers come from the same repository read as the task header's, and
what can be published from the same ``conditions`` the publication refuses with. What can be
published is for the task's project leaders: the service decides from the grant's roles and
gives everyone else ``None``. The counts come from the rounds, never from the drawn items, so
the number of statements does not grow with either. It only reads, and reads everything from
one ``read_snapshot``, so a publication committed meanwhile is seen whole or not at all.
"""

import uuid
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.publication_checks import PublicationFacts, conditions, publication_kinds
from app.modules.task.repository import (
    TaskSettingsRepository,
    TrialRoundRepository,
    TrialRoundRow,
)
from app.modules.task.schemas import (
    RoundIaaStatus,
    TaskOverviewData,
    TaskPublicationConditionData,
    TaskPublicationOptionData,
    TaskTrialRoundData,
)
from app.modules.task.service.dataset_sources import get_dataset_item_source
from app.modules.task.service.publication_facts import PublicationFactsReader
from app.modules.task.statuses import TaskStatus, as_task_status
from app.modules.task.work_states import RunType

__all__ = ["TaskOverviewService", "get_task_overview_service"]


def _iaa_status(row: TrialRoundRow) -> RoundIaaStatus | None:
    """Return how far the round's agreement is; ``None`` until the round has ended."""
    if row.completed_at is None:
        return None
    if row.iaa_status == "done":
        return "computed" if row.has_value else "uncomputable"
    return "failed" if row.iaa_status == "failed" else "pending"


def _round(row: TrialRoundRow) -> TaskTrialRoundData:
    return TaskTrialRoundData(
        cycle_no=row.cycle_no,
        round_no=row.round_no,
        item_count=row.item_count,
        annotators_per_item=row.annotators_per_item,
        completed_at=row.completed_at,
        iaa_status=_iaa_status(row),
        agreement=None,
    )


def _next_round_no(status: TaskStatus, latest: int | None) -> int | None:
    if status == "draft":
        return 1
    if status in ("dry_run_in_progress", "waiting_iaa_confirmation"):
        return (latest or 0) + 1
    return None


def _option(
    kind: RunType, facts: PublicationFacts, round_no: int | None
) -> TaskPublicationOptionData:
    listed = conditions(kind, facts)
    later_round = kind == "dry_run" and round_no is not None and round_no > 1
    return TaskPublicationOptionData(
        kind=kind,
        item_count=facts.sampling_value if kind == "dry_run" else facts.pool,
        revision_notes_required=later_round,
        arbiter_missing=facts.arbiters == 0,
        can_publish=all(condition.met for condition in listed),
        conditions=[
            TaskPublicationConditionData(
                key=condition.key,
                met=condition.met,
                required=condition.required,
                actual=condition.actual,
            )
            for condition in listed
        ],
    )


class TaskOverviewService:
    """Answers the overview for one granted caller; reads only.

    Args:
        db: The request's session; only read.
        source: Where the task's dataset is read.
    """

    def __init__(self, db: AsyncSession, *, source: DatasetItemSource) -> None:
        self._db = db
        self._tasks = TaskSettingsRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._facts = PublicationFactsReader(db, source)

    async def get(self, grant: AccessGrant) -> TaskOverviewData:
        """Return the granted task's rounds, counts and, for its leaders, what is next.

        Args:
            grant: The ``task.detail.view`` grant of the task-scoped request.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            Exception: Whatever a read raises, unchanged.
        """
        if grant.task_id is None:
            raise ValueError("the task overview needs a task-scoped grant")
        async with read_snapshot(self._db):
            return await self._read(grant, grant.task_id)

    async def _read(self, grant: AccessGrant, task_id: uuid.UUID) -> TaskOverviewData:
        """Read and compose the overview; every read belongs to the caller's snapshot."""
        task = await self._tasks.find_settings(task_id)
        if task is None:
            raise NotFoundError
        status = as_task_status(task.status)
        cycle = await self._rounds.current_cycle(task.id)
        latest = None if cycle is None else cycle.latest_round
        latest_no = None if latest is None else latest.round_no
        next_no = _next_round_no(status, latest_no)
        leads = "project_leader" in grant.task_roles
        kinds = publication_kinds(status) if leads else ()
        options: list[TaskPublicationOptionData] = []
        if kinds:
            facts = await self._facts.read(task, cycle)
            dataset = facts.dataset
            options = [_option(kind, facts, next_no) for kind in kinds]
        else:
            dataset = await self._facts.dataset(task.id, cycle)
        total = None if dataset is None else dataset.item_count
        used = None if cycle is None else cycle.used_items
        return TaskOverviewData(
            status=status,
            current_cycle_no=None if cycle is None else cycle.cycle_no,
            current_round_no=latest_no,
            next_round_no=next_no,
            total_item_count=total,
            used_trial_item_count=used,
            official_pool_item_count=(
                None if total is None or used is None else max(total - used, 0)
            ),
            cycles=[],
            rounds=[_round(row) for row in await self._rounds.rounds(task.id)],
            progress=None,
            publications=options if leads else None,
        )


def get_task_overview_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    source: Annotated[DatasetItemSource, Depends(get_dataset_item_source)],
) -> TaskOverviewService:
    """FastAPI dependency: a ``TaskOverviewService`` over the request's session."""
    return TaskOverviewService(db, source=source)
