"""Reading one task's detail (spec 03-03; system-design §元件清單, §權限檢查點).

``TaskDetailService.get`` runs after ``require_permission(task.detail.view)`` has granted
the request, so the caller holds an effective role in the task and one of those roles has
the cell on. It reads the task once more, because the task may have been archived since the
grant, with the latest round of its current cycle and the total of its dataset, and decides
four task-layer keys for the caller's effective roles with ``Authorizer.task_cells`` and
``TaskCells.allows``: the same cell rule as step 3, inside the PRD ceiling and as a union.
Advancing the task is not a cell yet (``task.lifecycle.manage`` is not enabled): it follows
from leading the task, the way ``TASK_LEADER_ONLY`` decides it for the publication itself.
The service only reads and never commits; a failed read is a server fault and is passed on,
never turned into ``False``.
"""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant, Authorizer, get_authorizer
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.permissions import TASK_ROLES, PermissionKey
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.repository import TaskRepository, TrialRoundRepository
from app.modules.task.schemas import TaskDetailData, TaskViewerData
from app.modules.task.service.dataset_sources import (
    BoundDatasetSource,
    get_dataset_item_source,
    total_item_count,
)
from app.modules.task.statuses import as_task_status, stage_of

__all__ = ["TaskDetailService", "get_task_detail_service"]


class TaskDetailService:
    """Answers the task detail for one granted caller; reads only.

    Args:
        db: The request's session; only read.
        authorizer: Reads the matrix cells of every boolean but one.
        tasks: Reads the task; built over ``db`` when omitted.
        source: Where the task's dataset is read; the bound version when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        authorizer: Authorizer,
        tasks: TaskRepository | None = None,
        source: DatasetItemSource | None = None,
    ) -> None:
        self._db = db
        self._authorizer = authorizer
        self._tasks = tasks or TaskRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._source = source or BoundDatasetSource()

    async def get(self, grant: AccessGrant) -> TaskDetailData:
        """Return the granted task's detail and what the caller may do in it.

        Args:
            grant: The ``task.detail.view`` grant of a task-scoped request; its
                ``task_roles`` are the effective roles step 2 read.

        Returns:
            The task's ID, name, status, annotation stage, current round and item total, and the
            caller's roles in matrix column order with the five booleans.

        Raises:
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped, or a stored status is not a task
                status (the database forbids it).
            Exception: Whatever reading the task or the matrix raises, unchanged: a failed
                read is a server fault, not a closed cell.
        """
        if grant.task_id is None:
            raise ValueError("the task detail needs a task-scoped grant")
        # One state for the status and the round: a publication may commit between the two.
        async with read_snapshot(self._db):
            row = await self._tasks.find_detail(grant.task_id)
            cycle = await self._rounds.current_cycle(grant.task_id)
            total = await total_item_count(self._db, self._source, grant.task_id)
        if row is None:
            raise NotFoundError
        status = as_task_status(row.status)
        # Each needs the ones before it, as the routes of the dataset ask for them in turn.
        can_edit = await self._allows(PermissionKey.TASK_DETAIL_EDIT, grant)
        can_view = can_edit and await self._allows(PermissionKey.DATASET_INGESTION_VIEW, grant)
        can_replace = can_view and await self._allows(PermissionKey.DATASET_INGESTION_CREATE, grant)
        latest = None if cycle is None else cycle.latest_round
        return TaskDetailData(
            id=row.id,
            name=row.name,
            status=status,
            annotation_stage=stage_of(status),
            current_round_no=None if latest is None else latest.round_no,
            total_item_count=total,
            viewer=TaskViewerData(
                roles=[role for role in TASK_ROLES if role in grant.task_roles],
                can_edit_settings=can_edit,
                can_manage_members=await self._allows(PermissionKey.TASK_MEMBERS_MANAGE, grant),
                can_manage_lifecycle="project_leader" in grant.task_roles,
                can_view_dataset=can_view,
                can_replace_dataset=can_replace,
            ),
        )

    async def _allows(self, key: PermissionKey, grant: AccessGrant) -> bool:
        cells = await self._authorizer.task_cells(key, self._db)
        return cells.allows(grant.task_roles)


def get_task_detail_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    authorizer: Annotated[Authorizer, Depends(get_authorizer)],
    source: Annotated[DatasetItemSource, Depends(get_dataset_item_source)],
) -> TaskDetailService:
    """FastAPI dependency: a ``TaskDetailService`` over the request's session."""
    return TaskDetailService(db, authorizer=authorizer, source=source)
