"""The annotation workspace of one annotator: the frame, the left column and a question (04-02).

Every answer is one ``read_snapshot``, in which the task and the role are looked up again, so
nobody gets half an answer after losing the role. All of it is about the caller's own share of
the latest run; an item outside it is not found, or replaced by the first one in the frame, and
neither says why. Which columns of an item can be told is decided by ``ItemTextReader`` alone.
Nothing here knows how many items a stage has, who else works on it or that a test set exists
(Hard Rule 6), and nothing records that an item was opened: the page also asks for the next one.
"""

import asyncio
import uuid
from collections.abc import Mapping
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.task.item_fields import content_columns, item_fields
from app.modules.task.item_summary import ItemSummary
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationWorkspaceRepository,
    AnnotatorShareRepository,
    ShareItemRow,
)
from app.modules.task.schemas import (
    AnnotationWorkspaceCurrentItemData,
    AnnotationWorkspaceData,
    AnnotationWorkspaceItemContentData,
    AnnotationWorkspaceItemData,
    ItemFieldData,
)
from app.modules.task.service.annotation_tasks import (
    STATUS_OF,
    find_granted_task,
    frozen_settings,
    output_types_of,
)
from app.modules.task.service.annotator_work import AnnotatorWorkReader, ShareKey
from app.modules.task.service.item_texts import ItemTextReader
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
        self._texts = ItemTextReader(db)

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
        """Return one page of the left column, in list order.

        Args:
            grant: The grant of an annotator.
            run_type: The stage; empty when it has not started.
            limit: The page size, at most 100.
            offset: How many of the caller's items to skip; past the end the page is empty.
            locale: The request's language, for the counts in a summary.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        now = self._clock()
        total = 0
        rows: list[ShareItemRow] = []
        summaries: Mapping[uuid.UUID, ItemSummary] = {}
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                share = ShareKey(row.membership_id, run_id)
                total = (await self._work.read([share], now=now))[share].item_count
                if offset < total:
                    rows = await self._shares.page(share, None, limit, offset)
                    summaries = await self._texts.queue_summaries(
                        frozen_settings(row), [each.item_id for each in rows], locale
                    )
        return PaginatedResponse[AnnotationWorkspaceItemData](
            items=[
                AnnotationWorkspaceItemData(
                    dataset_item_id=each.item_id,
                    # Not ``each.position``: that one is the place in everybody's list.
                    position=position,
                    status=STATUS_OF[each.state],
                    summary=summaries[each.item_id].text,
                    turn_count=summaries[each.item_id].turn_count,
                    speaker_count=summaries[each.item_id].speaker_count,
                )
                for position, each in enumerate(rows, start=offset + 1)
            ],
            total=total,
            limit=limit,
            offset=offset,
        )

    async def item(
        self, grant: AccessGrant, run_type: RunType, item_id: str
    ) -> AnnotationWorkspaceItemContentData:
        """Return one question of the caller's own share, whole.

        Args:
            grant: The grant of an annotator.
            run_type: The stage the item belongs to.
            item_id: The item asked for, as it came.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the item is not in
                the caller's share now; the two are never told apart.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        wanted = _as_id(item_id)
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if wanted is None or run_id is None:
                raise NotFoundError
            if not await self._shares.holds(ShareKey(row.membership_id, run_id), wanted):
                raise NotFoundError
            columns = content_columns(frozen_settings(row))
            values = await self._texts.content(columns, wanted)
        fields = await asyncio.to_thread(item_fields, columns, values)
        return AnnotationWorkspaceItemContentData(
            dataset_item_id=wanted,
            fields=[
                ItemFieldData(name=each.name, role=each.role, format=each.format, text=each.text)
                for each in fields
            ],
        )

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
