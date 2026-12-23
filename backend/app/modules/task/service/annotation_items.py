"""One page of an annotator's own items in a stage (spec 04-01 §標記員視圖的清單).

The total comes from ``AnnotatorWorkReader``, like the card's numbers, so the two never count
differently. The rows come in the order the run's list was drawn in, and there is no other: an
order that depended on the data could tell the test set (Hard Rule 6). How an item is named is
decided for the whole dataset by ``ItemTextReader``. A reviewer's page is empty until #776 lists
review units.
"""

from collections.abc import Mapping
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.schemas import PaginatedResponse
from app.modules.task.item_summary import RunItem
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    AnnotatorShareRepository,
)
from app.modules.task.repository.slot_states import SlotState
from app.modules.task.schemas import AnnotationItemData, AnnotationItemStatus
from app.modules.task.service.annotation_tasks import find_granted_task
from app.modules.task.service.annotator_work import AnnotatorWorkReader, ShareKey
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.work_states import RunType

__all__ = ["AnnotationItemService", "get_annotation_item_service"]

_STATE_OF: Mapping[AnnotationItemStatus, SlotState] = {
    "submitted": "submitted",
    "saved": "draft",
    "pending": "pending",
}
_STATUS_OF: Mapping[str, AnnotationItemStatus] = {
    state: status for status, state in _STATE_OF.items()
}


def _frozen_settings(row: AnnotationTaskRow) -> StoredSettings:
    """Return the configuration the cycle froze; only its payload is frozen, the rest is empty."""
    return StoredSettings.from_payload(
        name=row.name,
        sampling_value=0,
        payload=row.settings,
        agreement_overrides={},
        reset_setting_keys=(),
    )


class AnnotationItemService:
    """Answers for one granted caller; reads only.

    Args:
        db: The request's session; only read.
        clock: The current time.
    """

    def __init__(self, db: AsyncSession, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._clock = clock
        self._tasks = AnnotationTaskRepository(db)
        self._shares = AnnotatorShareRepository(db)
        self._work = AnnotatorWorkReader(db)
        self._texts = ItemTextReader(db)

    async def list(
        self,
        grant: AccessGrant,
        run_type: RunType,
        status: AnnotationItemStatus | None,
        limit: int,
        offset: int,
    ) -> PaginatedResponse[AnnotationItemData]:
        """Return one page of the caller's own items, in list order.

        Args:
            grant: The grant of the acting role.
            run_type: The stage; empty when it has not started.
            status: Only the items with this status, or ``None`` for all of them.
            limit: The page size, at most 100.
            offset: How many matches to skip; past the end the page is empty.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if row.role != "annotator" or run_id is None:
                return _page([], 0, limit, offset)
            share = ShareKey(row.membership_id, run_id)
            work = (await self._work.read([share], now=self._clock()))[share]
            total = work.item_count if status is None else work.by_status[status]
            if offset >= total:
                return _page([], total, limit, offset)
            state = None if status is None else _STATE_OF[status]
            rows = await self._shares.page(share, state, limit, offset)
            labels = await self._texts.labels(
                _frozen_settings(row),
                row.dataset_version_id,
                [RunItem(each.item_id, each.position) for each in rows],
            )
        items = [
            AnnotationItemData(
                dataset_item_id=each.item_id,
                sample_id=labels[each.item_id],
                status=_STATUS_OF[each.state],
                submitted_at=each.submitted_at,
            )
            for each in rows
        ]
        return _page(items, total, limit, offset)


def _page(
    items: list[AnnotationItemData], total: int, limit: int, offset: int
) -> PaginatedResponse[AnnotationItemData]:
    return PaginatedResponse[AnnotationItemData](
        items=items, total=total, limit=limit, offset=offset
    )


def get_annotation_item_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AnnotationItemService:
    """FastAPI dependency: an ``AnnotationItemService`` over the request's session."""
    return AnnotationItemService(db)
