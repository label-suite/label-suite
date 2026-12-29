"""A reviewer's annotation list, with one row for each of his review units.

Spec 04-01 §審核員視圖的清單; reviewer-list-rows system-design §一頁怎麼組. A page is one
``read_snapshot``, and how many statements it takes depends on neither the run nor the page. Which
units are his is said by ``ReviewerShareRepository`` alone, as for the workspace's left column, and
what he can do with one by ``ReviewViewerReader`` alone. What was done with one, and how long that
took, comes from ``HistoryReader``. Nothing here tells whom a unit belongs to, who reviewed it or
that somebody has not submitted yet (Hard Rule 6), and nothing is written.
"""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Annotated

from anyio import CapacityLimiter
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.errors import ReviewOwnItemPendingError
from app.modules.task.history_types import TimedUnitActivity, UnitActivity
from app.modules.task.item_summary import RunItem
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    ReviewUnitRow,
)
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.repository.reviewer_share import ReviewerShareRepository
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.schemas.review_list import (
    ReviewListContentData,
    ReviewListItemData,
    ReviewListItemUnitData,
    ReviewListUnitData,
    ReviewTotalTimeData,
    ReviewUnitPageData,
)
from app.modules.task.schemas.review_workspace import ReviewAnnotatorData
from app.modules.task.search_rules import Search
from app.modules.task.service.annotation_tasks import find_granted_task, frozen_settings
from app.modules.task.service.history_reader import HistoryReader
from app.modules.task.service.item_search import shows_ids
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.service.member_directory import annotator_names
from app.modules.task.service.review_list_answers import ItemAnswers, ReviewAnswerReader
from app.modules.task.service.review_list_search import ReviewUnitSearch, WantedUnits
from app.modules.task.service.review_viewer import ReviewViewer, ReviewViewerReader
from app.modules.task.service.workspace_parts import get_output_settings_catalog
from app.modules.task.work_states import ReviewUnitState, RunType
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = [
    "MAX_CONCURRENT_ITEMS",
    "ReviewListService",
    "ReviewQuery",
    "get_review_list_service",
]

MAX_CONCURRENT_ITEMS = 1
"""How many items with large answers one process reads at once; each takes much memory."""


@dataclass(frozen=True, slots=True)
class ReviewQuery:
    """Which of his units a reviewer asks for; what is given has to hold together.

    Attributes:
        state: Only the units in this state, or ``None`` for all of them.
        search: Only the units it finds, or ``None`` for all of them.
    """

    state: ReviewUnitState | None = None
    search: Search | None = None


def _total_time(done: UnitActivity | None) -> ReviewTotalTimeData | None:
    """Return how long a unit took; nothing for whoever the history does not tell (A-2, A-3)."""
    if not isinstance(done, TimedUnitActivity):
        return None
    if done.total.state != "measured":
        return ReviewTotalTimeData(state="unknown", lead_time_ms=None)
    return ReviewTotalTimeData(state="measured", lead_time_ms=done.total.lead_time_ms)


def _content(
    unit_id: uuid.UUID, answers: ItemAnswers | None, done: UnitActivity | None
) -> ReviewListContentData:
    """Return what a row says of the answers; without them that they have to be asked for."""
    return ReviewListContentData(
        answers_deferred=answers is None,
        results=None if answers is None else answers.results[unit_id],
        statistics=None if answers is None else answers.statistics,
        total_time=_total_time(done),
    )


class ReviewListService:
    """Answers for one granted reviewer; reads only.

    Args:
        db: The request's session; only read.
        catalog: The platform's output types and what each one declares.
        places: The places of the items read on their own, one limiter for the process.
    """

    def __init__(
        self, db: AsyncSession, *, catalog: WorkspaceCatalog, places: CapacityLimiter
    ) -> None:
        self._db = db
        self._tasks = AnnotationTaskRepository(db)
        self._viewers = ReviewViewerReader(db)
        self._places = places
        self._items = ReviewViewerRepository(db)
        self._shares = ReviewerShareRepository(db)
        self._answers = ReviewAnswerReader(db, catalog=catalog)
        self._history = HistoryReader(db)
        self._search = ReviewUnitSearch(db)
        self._texts = ItemTextReader(db)
        self._prepared = SearchTextRepository(db)

    async def list(
        self,
        grant: AccessGrant,
        run_type: RunType,
        query: ReviewQuery,
        limit: int,
        offset: int,
        locale: str,
    ) -> ReviewUnitPageData:
        """Return one page of the caller's review units, in the stage's list order.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage; empty when it has not started.
            query: Which of them.
            limit: The page size, at most 100.
            offset: How many matches to skip; past the end the page is empty.
            locale: The request's language: that of the counts in a summary, and of the words a
                search is compared with.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            RuntimeError: A unit is assigned and reviewed in a way that cannot be.
            SearchTextsMissingError: The units cannot be searched yet; a server fault.
            StoredAnswerError: An answer of the page is broken; a server fault.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        unit_count = total = 0
        rows: Sequence[ReviewListUnitData] = ()
        units: Sequence[ReviewUnitRow] = ()
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                viewer = await self._viewers.viewer(
                    row.task_id, grant.principal.user_id, row.membership_id
                )
                unit_count = await self._shares.count(viewer, run_id, None)
                if unit_count and query.search is not None:
                    wanted = WantedUnits(query.search, locale, query.state)
                    found = await self._search.find(
                        viewer, row, run_id, wanted, limit=limit, offset=offset
                    )
                    total, units = found.total, found.rows
                elif unit_count:
                    total, units = await self._page(
                        viewer, row.task_id, run_id, query.state, limit, offset
                    )
                if units:
                    rows = await self._rows(row, run_id, viewer, units, locale)
        return ReviewUnitPageData(
            items=[*rows],
            total=total,
            limit=limit,
            offset=offset,
            unit_count=unit_count,
            run_id=run_id,
        )

    async def _page(
        self,
        viewer: ReviewViewer,
        task_id: uuid.UUID,
        run_id: uuid.UUID,
        state: ReviewUnitState | None,
        limit: int,
        offset: int,
    ) -> tuple[int, Sequence[ReviewUnitRow]]:
        """Return how many units are in a state, or in any, and those of the page."""
        total = await self._shares.count(viewer, run_id, state)
        if offset >= total:
            return total, ()
        return total, await self._shares.page(viewer, task_id, run_id, limit, offset, state)

    async def _rows(
        self,
        row: AnnotationTaskRow,
        run_id: uuid.UUID,
        viewer: ReviewViewer,
        units: Sequence[ReviewUnitRow],
        locale: str,
    ) -> Sequence[ReviewListUnitData]:
        """Return the rows of a page."""
        config = frozen_settings(row)
        items = {
            each.dataset_item_id: RunItem(each.dataset_item_id, each.list_position)
            for each in units
        }
        # In the order of the page: its first items are the ones whose answers have room.
        slots = sorted(
            await self._answers.slots(run_id, items), key=lambda slot: items[slot.item_id].position
        )
        people: defaultdict[uuid.UUID, dict[uuid.UUID, uuid.UUID]] = defaultdict(dict)
        for slot in slots:
            people[slot.item_id][slot.membership_id] = slot.user_id
        names = await annotator_names(self._db, people)
        submitted_at = {slot.slot_id: slot.submitted_at for slot in slots}
        unit_ids = [each.assignment_id for each in units]
        texts = await self._texts.list_summaries(
            config,
            [*items.values()],
            locale,
            named=await shows_ids(self._prepared, row.config_version_id, unit_ids),
        )
        branches = await self._viewers.branches(viewer, units)
        reader = await self._history.viewer(row.task_id, viewer.user_id, "reviewer")
        if reader is None:
            raise NotFoundError
        activity = await self._history.activity(reader, unit_ids)
        # Answers come last, and never those of an item he still has to annotate himself: they are
        # not even read, so that nothing, not the time either, tells of them (D3).
        owed = await self._viewers.own_open_items(run_id, viewer.user_id, items)
        answers = await self._answers.page(
            run_id, config, [slot for slot in slots if slot.item_id not in owed], unit_ids
        )
        rows = list[ReviewListUnitData]()
        for each in units:
            named = names[each.dataset_item_id, each.annotator_membership_id]
            text, done = texts[each.dataset_item_id], activity.get(each.assignment_id)
            rows.append(
                ReviewListUnitData(
                    unit_id=each.assignment_id,
                    dataset_item_id=each.dataset_item_id,
                    sample_id=text.label,
                    summary=text.summary,
                    annotator=ReviewAnnotatorData(
                        annotator_id=each.annotator_membership_id, name=named.name, code=named.code
                    ),
                    state=each.state,
                    action="arbitrate" if branches[each.assignment_id] == "arbitration" else "edit",
                    submitted_at=submitted_at[each.assignment_id],
                    last_action=None if done is None else done.last_action,
                    last_activity_at=None if done is None else done.last_at,
                    review=None
                    if each.dataset_item_id in owed
                    else _content(each.assignment_id, answers.get(each.dataset_item_id), done),
                )
            )
        return rows

    async def item(self, grant: AccessGrant, run_type: RunType, item_id: str) -> ReviewListItemData:
        """Return the answers of one item, however large they are.

        That the caller still has to annotate it himself is said before anybody looks for a unit,
        so that the refusal does not tell whether he has one.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage the item is looked for in.
            item_id: The item asked for, as it came.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the caller has no unit
                of such an item in the stage; they are never told apart.
            ReviewOwnItemPendingError: He still has to annotate the item himself.
            StoredAnswerError: An answer is broken; a server fault.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        try:
            wanted = uuid.UUID(item_id)
        except ValueError:
            raise NotFoundError from None
        # Whoever waits holds no connection; nothing was written, so there is nothing to lose.
        await self._db.rollback()
        async with self._places, read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id, user_id = row.run_id(run_type), grant.principal.user_id
            if run_id is None or await self._items.first_slot(run_id, wanted) is None:
                raise NotFoundError
            if await self._viewers.own_open_items(run_id, user_id, [wanted]):
                raise ReviewOwnItemPendingError
            viewer = await self._viewers.viewer(row.task_id, user_id, row.membership_id)
            found = await self._shares.of_item(viewer, row.task_id, run_id, wanted)
            if not found:
                raise NotFoundError
            units = [unit.assignment_id for unit in found]
            slots = await self._answers.slots(run_id, [wanted])
            answers = await self._answers.item(run_id, frozen_settings(row), slots, units)
        return ReviewListItemData(
            dataset_item_id=wanted,
            statistics=answers.statistics,
            units=[
                ReviewListItemUnitData(unit_id=unit, results=answers.results[unit])
                for unit in units
            ],
        )


def get_review_list_service(
    request: Request,
    db: Annotated[AsyncSession, Depends(get_db)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> ReviewListService:
    """FastAPI dependency: a ``ReviewListService`` over the request's session."""
    return ReviewListService(
        db,
        catalog=WorkspaceCatalog(types, settings),
        places=request.app.state.review_item_limiter,
    )
