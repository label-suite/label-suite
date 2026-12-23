"""The annotation workspace of one annotator: the frame, the left column and a question (04-02).

Every answer is one ``read_snapshot``, in which the task and the role are looked up again, so
nobody gets half an answer after losing the role. All of it is about the caller's own share of
the latest run; an item outside it is not found, or replaced by the first one in the frame, and
neither says why. Which columns of an item can be told is decided by ``ItemTextReader`` alone.
Nothing here knows how many items a stage has, who else works on it or that a test set exists
(Hard Rule 6), and nothing records that an item was opened: the page also asks for the next one.
"""

import uuid
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.schemas import PaginatedResponse
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationWorkspaceRepository,
    AnnotatorShareRepository,
)
from app.modules.task.schemas import (
    AnnotationWorkspaceCurrentItemData,
    AnnotationWorkspaceData,
    AnnotationWorkspaceItemContentData,
    AnnotationWorkspaceItemData,
)
from app.modules.task.service.annotation_tasks import find_granted_task, output_types_of
from app.modules.task.service.annotator_work import AnnotatorWorkReader, ShareKey
from app.modules.task.work_states import RunType

__all__ = ["AnnotationWorkspaceService", "get_annotation_workspace_service"]


def _as_id(value: str) -> uuid.UUID | None:
    """Return the ID a request names, or ``None`` when it is none."""
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


class AnnotationWorkspaceService:
    """Answers for one granted annotator; reads only.

    Args:
        db: The request's session; only read.
        catalog: The platform's output types, for their names and colour groups.
        clock: The current time.
    """

    def __init__(
        self, db: AsyncSession, *, catalog: OutputTypeCatalog, clock: Clock = utc_now
    ) -> None:
        self._db = db
        self._catalog = catalog
        self._clock = clock
        self._tasks = AnnotationTaskRepository(db)
        self._shares = AnnotatorShareRepository(db)
        self._workspace = AnnotationWorkspaceRepository(db)
        self._work = AnnotatorWorkReader(db)

    async def open(
        self, grant: AccessGrant, run_type: RunType, wanted: str | None, locale: str
    ) -> AnnotationWorkspaceData:
        """Return the frame and the item to open.

        Args:
            grant: The grant of an annotator.
            run_type: The stage; it may not have started.
            wanted: The item asked for, as it came; anything but an item of the caller's share
                counts as none.
            locale: The request's language, for the output types' names.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        now = self._clock()
        items = submitted = 0
        guideline, current = "", None
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                share = ShareKey(row.membership_id, run_id)
                work = (await self._work.read([share], now=now))[share]
                items, submitted = work.item_count, work.by_status["submitted"]
                if items:
                    current = await self._current(share, wanted)
                    guideline = await self._workspace.annotator_guideline(run_id)
        return AnnotationWorkspaceData(
            task_name=row.name,
            output_types=output_types_of(row, self._catalog, locale),
            item_count=items,
            submitted_count=submitted,
            guideline_text=guideline,
            current_item=current,
        )

    async def items(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[AnnotationWorkspaceItemData]:
        """Return one page of the left column."""
        raise NotImplementedError

    async def item(
        self, grant: AccessGrant, run_type: RunType, item_id: str
    ) -> AnnotationWorkspaceItemContentData:
        """Return one question."""
        raise NotImplementedError

    async def _current(
        self, share: ShareKey, wanted: str | None
    ) -> AnnotationWorkspaceCurrentItemData:
        """Return the wanted item with its place, or the first one of a share that has any."""
        item_id = None if wanted is None else _as_id(wanted)
        position = None if item_id is None else await self._shares.position_of(share, item_id)
        if item_id is None or position is None:
            item_id, position = await self._shares.first_item(share), 1
        return AnnotationWorkspaceCurrentItemData(dataset_item_id=item_id, position=position)


def get_annotation_workspace_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> AnnotationWorkspaceService:
    """FastAPI dependency: an ``AnnotationWorkspaceService`` over the request's session."""
    return AnnotationWorkspaceService(db, catalog=catalog)
