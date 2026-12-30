"""The tasks somebody can annotate or review, and one of them in detail (spec 04-01).

A row or a card belongs to one role of the caller and never mixes two. An annotator gets their
own numbers from ``AnnotatorWorkReader``; for a reviewer they are ``None``, never 0, because the
numbers of a whole task are read on their own, where nothing an annotator asks can reach them.
Each answer is one ``read_snapshot``, in which the task and the role are looked up again, so a
member who was disabled or a task that was archived after the grant is "not found" and never a
half answer. Nothing here knows how many items a stage has, who else
works on it or that a test set exists (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping
from datetime import datetime
from typing import Annotated, cast

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import AccessGrant, Authorizer, get_authorizer
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey, TaskRole
from app.core.schemas import PaginatedResponse
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import AnnotationTaskRepository, AnnotationTaskRow
from app.modules.task.repository.slot_states import SlotState
from app.modules.task.schemas import (
    ActingRole,
    AnnotationItemStatus,
    AnnotationTaskData,
    AnnotationTaskOptionData,
    AnnotationWorkStatsData,
    OutputTypeOption,
)
from app.modules.task.service.annotator_work import AnnotatorWorkReader, ShareKey, WorkStats
from app.modules.task.statuses import as_task_status, stage_of
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.work_states import RunType

__all__ = [
    "STATE_OF",
    "STATUS_OF",
    "AnnotationTaskService",
    "find_granted_task",
    "frozen_settings",
    "get_annotation_task_service",
    "output_types_of",
    "shown_round",
    "stage_now",
]

STATE_OF: Mapping[AnnotationItemStatus, SlotState] = {
    "submitted": "submitted",
    "saved": "draft",
    "pending": "pending",
}
"""The slot state behind each status an annotator sees."""

STATUS_OF: Mapping[str, AnnotationItemStatus] = {
    state: status for status, state in STATE_OF.items()
}
"""The status an annotator sees for each slot state of their own share."""

_KEYS: tuple[tuple[TaskRole, PermissionKey], ...] = (
    ("annotator", PermissionKey.ANNOTATION_ANNOTATE),
    ("reviewer", PermissionKey.ANNOTATION_REVIEW),
)


async def find_granted_task(
    tasks: AnnotationTaskRepository, grant: AccessGrant
) -> AnnotationTaskRow:
    """Return the granted task as its acting role sees it, looked up again in this transaction.

    Raises:
        NotFoundError: The caller no longer holds the role or the task cannot be seen any more.
        ValueError: The grant names no task or no acting role; a wiring error.
    """
    if grant.task_id is None or grant.acting_role is None:
        raise ValueError("this needs a grant with a task and an acting role")
    row = await tasks.find(grant.task_id, grant.principal.user_id, grant.acting_role)
    if row is None:
        raise NotFoundError
    return row


def frozen_settings(row: AnnotationTaskRow) -> StoredSettings:
    """Return the configuration the cycle froze; only its payload is frozen, the rest is empty."""
    return StoredSettings.from_payload(
        name=row.name,
        sampling_value=0,
        payload=row.settings,
        agreement_overrides={},
        reset_setting_keys=(),
    )


def shown_round(row: AnnotationTaskRow, run_type: RunType) -> tuple[int | None, int | None]:
    """Return the cycle and the round a stage is shown with; the official run has neither.

    A task that went back to draft shows its next cycle, and one without a round the first.
    """
    if run_type == "official_run":
        return None, None
    return row.cycle_no if row.is_current else row.cycle_no + 1, row.round_no or 1


def _stats(stats: WorkStats | None) -> AnnotationWorkStatsData | None:
    if stats is None:
        return None
    return AnnotationWorkStatsData(
        completion_rate=float(stats.completion_rate),
        submitted_today=stats.submitted_today,
        average_minutes_per_item=stats.average_minutes_per_item,
        all_submitted=stats.all_submitted,
    )


def _share(row: AnnotationTaskRow, run_type: RunType) -> ShareKey | None:
    """Return the annotator's own part of the run a stage shows; ``None`` without one."""
    run_id = row.run_id(run_type)
    if row.role != "annotator" or run_id is None:
        return None
    return ShareKey(row.membership_id, run_id)


def stage_now(row: AnnotationTaskRow) -> RunType:
    """Return the stage the task is in; a task that is a draft again goes on with a dry run."""
    return stage_of(as_task_status(row.status)) or "dry_run"


def output_types_of(
    row: AnnotationTaskRow, catalog: OutputTypeCatalog, locale: str
) -> list[OutputTypeOption]:
    """Return the task's output types as published last, in its order."""
    return [catalog.option(str(key), locale) for key in row.settings["outputs"]]


class AnnotationTaskService:
    """Answers for one caller; reads only.

    Args:
        db: The request's session; only read.
        authorizer: Reads which of the two roles the platform lets work.
        catalog: The platform's output types, for their names and colour groups.
        clock: The current time; it decides which day is today.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        authorizer: Authorizer,
        catalog: OutputTypeCatalog,
        clock: Clock = utc_now,
    ) -> None:
        self._db = db
        self._authorizer = authorizer
        self._catalog = catalog
        self._clock = clock
        self._tasks = AnnotationTaskRepository(db)
        self._work = AnnotatorWorkReader(db)

    async def list(
        self, principal: Principal, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[AnnotationTaskOptionData]:
        """Return one page of the tasks the caller can work on, a row per role.

        A role whose cell is off is left out, like a task that cannot be seen; the total does
        not count them.

        Args:
            principal: The caller; only the account is used.
            limit: The page size.
            offset: How many rows to skip.
            locale: The request's language, for the output types' names.

        Raises:
            Exception: Whatever a read raises, unchanged; a failed read is not an empty page.
        """
        roles = [role for role, key in _KEYS if await self._is_open(role, key)]
        if not roles:
            return PaginatedResponse[AnnotationTaskOptionData](
                items=[], total=0, limit=limit, offset=offset
            )
        now = self._clock()
        async with read_snapshot(self._db):
            page = await self._tasks.page(principal.user_id, roles, limit, offset)
            shares = [_share(row, stage_now(row)) for row in page.rows]
            work = await self._work.read([each for each in shares if each is not None], now=now)
        return PaginatedResponse[AnnotationTaskOptionData](
            items=[
                AnnotationTaskOptionData(
                    task_id=row.task_id,
                    task_name=row.name,
                    acting_role=cast(ActingRole, row.role),
                    run_type=stage_now(row),
                    output_types=output_types_of(row, self._catalog, locale),
                    work_stats=None if share is None else _stats(work[share].stats),
                )
                for row, share in zip(page.rows, shares, strict=True)
            ],
            total=page.total,
            limit=limit,
            offset=offset,
        )

    async def get(self, grant: AccessGrant, run_type: RunType, locale: str) -> AnnotationTaskData:
        """Return the granted task as the acting role sees it in one stage.

        Args:
            grant: The grant of the acting role.
            run_type: The stage to look at; it may not have started.
            locale: The request's language, for the output types' names.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        now = self._clock()
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            count, stats, resume = await self._own(row, run_type, now)
        cycle_no, round_no = shown_round(row, run_type)
        return AnnotationTaskData(
            task_id=row.task_id,
            task_name=row.name,
            acting_role=cast(ActingRole, row.role),
            run_type=run_type,
            output_types=output_types_of(row, self._catalog, locale),
            cycle_no=cycle_no,
            round_no=round_no,
            item_count=count,
            work_stats=_stats(stats),
            resume_dataset_item_id=resume,
        )

    async def _own(
        self, row: AnnotationTaskRow, run_type: RunType, now: datetime
    ) -> tuple[int | None, WorkStats | None, uuid.UUID | None]:
        """Return the annotator's number of items, progress and next item."""
        if row.role != "annotator":
            return None, None, None
        share = _share(row, run_type)
        if share is None:
            return 0, None, None
        work = await self._work.read([share], now=now)
        resume = await self._work.resume_items(work)
        return work[share].item_count, work[share].stats, resume.get(share)

    async def _is_open(self, role: TaskRole, key: PermissionKey) -> bool:
        cells = await self._authorizer.task_cells(key, self._db)
        return cells.allows(frozenset({role}), acting_role=role)


def get_annotation_task_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    authorizer: Annotated[Authorizer, Depends(get_authorizer)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> AnnotationTaskService:
    """FastAPI dependency: an ``AnnotationTaskService`` over the request's session."""
    return AnnotationTaskService(db, authorizer=authorizer, catalog=catalog)
