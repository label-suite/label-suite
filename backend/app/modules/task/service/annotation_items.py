"""One page of an annotator's own items in a stage (spec 04-01 §標記員視圖的清單).

The total comes from ``AnnotatorWorkReader``, like the card's numbers, so the two never count
differently. The rows come in the order the run's list was drawn in, and there is no other: an
order that depended on the data could tell the test set (Hard Rule 6). How an item is named and
summed up is decided for the whole dataset by ``ItemTextReader``. What was done with it last comes
from ``HistoryReader``, which decides what the caller may know: for an annotator only what they
did themselves. A search goes through ``ItemSearch``, and what is shown of a match is the same.
A reviewer's page is empty until #776 lists review units.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.task.history_types import UnitActivity
from app.modules.task.item_summary import RunItem
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    AnnotatorShareRepository,
    ShareItemRow,
)
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.schemas import AnnotationItemData, AnnotationItemStatus
from app.modules.task.search_rules import LightRow
from app.modules.task.service.annotation_tasks import (
    STATE_OF,
    STATUS_OF,
    find_granted_task,
    frozen_settings,
)
from app.modules.task.service.annotator_work import AnnotatorWorkReader, ShareKey
from app.modules.task.service.history_reader import HistoryReader
from app.modules.task.service.item_search import ItemSearch, Wanted, report_missing
from app.modules.task.service.item_texts import ItemTextReader, ListText
from app.modules.task.work_states import RunType

__all__ = ["AnnotationItemService", "ItemQuery", "Search", "get_annotation_item_service"]


@dataclass(frozen=True, slots=True)
class Search:
    """What somebody typed, from ``needle_of``, and the time zone of their device."""

    needle: str = field(repr=False)
    zone: ZoneInfo


@dataclass(frozen=True, slots=True)
class ItemQuery:
    """Which of their items somebody asks for; what is given has to hold together.

    Attributes:
        status: Only the items with this status, or ``None`` for all of them.
        search: Only the items it finds, or ``None`` for all of them.
    """

    status: AnnotationItemStatus | None = None
    search: Search | None = None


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
        self._history = HistoryReader(db)
        self._search = ItemSearch(db)
        self._prepared = SearchTextRepository(db)

    async def list(
        self,
        grant: AccessGrant,
        run_type: RunType,
        query: ItemQuery,
        limit: int,
        offset: int,
        locale: str,
    ) -> PaginatedResponse[AnnotationItemData]:
        """Return one page of the caller's own items, in list order.

        Args:
            grant: The grant of the acting role.
            run_type: The stage; empty when it has not started.
            query: Which of them.
            limit: The page size, at most 100.
            offset: How many matches to skip; past the end the page is empty.
            locale: The request's language: that of a summary that is a count, and of the
                status a search is compared with.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            SearchTextsMissingError: The items cannot be searched yet; a server fault.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if row.role != "annotator" or run_id is None:
                return _page([], 0, limit, offset)
            share = ShareKey(row.membership_id, run_id)
            total, rows = await self._matches(row, share, query, limit, offset, locale)
            if not rows:
                return _page([], total, limit, offset)
            texts = await self._texts.list_summaries(
                frozen_settings(row),
                [RunItem(each.item_id, each.position) for each in rows],
                locale,
                named=await self._named(row.config_version_id, rows),
            )
            viewer = await self._history.viewer(row.task_id, grant.principal.user_id, "annotator")
            if viewer is None:
                raise NotFoundError
            done = await self._history.activity(viewer, [each.assignment_id for each in rows])
        items = [_item(each, texts[each.item_id], done.get(each.assignment_id)) for each in rows]
        return _page(items, total, limit, offset)

    async def _named(
        self, config_version_id: uuid.UUID, rows: Sequence[ShareItemRow | LightRow]
    ) -> bool:
        """Return whether the page shows its items by their ``id``, all of them or none.

        Items that were not prepared show their place, as if the ``id`` could not be used: the
        list goes on working, and the log says what to do. Looking at the whole dataset version
        instead would make the time of this request tell about what others hold (Hard Rule 6).
        """
        slots = [each.assignment_id for each in rows]
        named = (await self._prepared.named_by_id(config_version_id, slots)).values()
        missing = sum(each is None for each in named)
        if missing:
            report_missing(config_version_id, missing)
        return all(named)

    async def _matches(
        self,
        row: AnnotationTaskRow,
        share: ShareKey,
        query: ItemQuery,
        limit: int,
        offset: int,
        locale: str,
    ) -> tuple[int, Sequence[ShareItemRow | LightRow]]:
        """Return how many items there are to show, and those of the page."""
        state = None if query.status is None else STATE_OF[query.status]
        if query.search is None:
            work = (await self._work.read([share], now=self._clock()))[share]
            total = work.item_count if query.status is None else work.by_status[query.status]
            if offset >= total:
                return total, []
            return total, await self._shares.page(share, state, limit, offset)
        wanted = Wanted(query.search.needle, query.search.zone, locale, state)
        found = await self._search.find(
            share, row.config_version_id, wanted, limit=limit, offset=offset
        )
        return found.total, found.rows


def _item(
    row: ShareItemRow | LightRow, text: ListText, last: UnitActivity | None
) -> AnnotationItemData:
    return AnnotationItemData(
        dataset_item_id=row.item_id,
        sample_id=text.label,
        status=STATUS_OF[row.state],
        submitted_at=row.submitted_at,
        summary=text.summary,
        last_action=None if last is None else last.last_action,
        last_activity_at=None if last is None else last.last_at,
    )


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
