"""The annotation workspace of a reviewer: the frame, the left column and a unit (spec 04-02).

Every answer is one ``read_snapshot``, in which the task and the role are looked up again. An item
the reviewer still has to annotate himself is refused before anything of a review unit is read, so
that the refusal is the same whether there is a unit, whose it is and how far it is (design D2).
What he can do with a unit is decided by ``ReviewViewerReader.branch`` alone, and which units are
his by ``ReviewerShareRepository`` alone. Nothing here tells whom a unit belongs to, whether
another reviewer did anything, how often or when somebody submitted, or that a test set exists
(Hard Rule 6), and nothing is written.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Annotated, Literal, cast

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.task.errors import ReviewOwnItemPendingError
from app.modules.task.item_summary import RunItem
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    ReviewUnitRow,
)
from app.modules.task.repository.review_guidelines import (
    GroupGuideline,
    ReviewGuidelineRepository,
    RunGuideline,
)
from app.modules.task.repository.review_viewers import (
    ItemAnnotator,
    ItemSlot,
    ReviewViewerRepository,
)
from app.modules.task.repository.reviewer_share import ReviewerShareRepository, ShareCounts
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.schemas import GuidelineGroup
from app.modules.task.schemas.review_workspace import (
    ReviewAnnotatorData,
    ReviewCurrentUnitData,
    ReviewGuidelineGroupData,
    ReviewWorkspaceData,
    ReviewWorkspaceSampleData,
    ReviewWorkspaceUnitContentData,
    ReviewWorkspaceUnitData,
)
from app.modules.task.service.annotation_tasks import find_granted_task, frozen_settings
from app.modules.task.service.item_search import report_missing
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.service.member_directory import AnnotatorName, annotator_names
from app.modules.task.service.review_unit_reader import ReviewUnitReader
from app.modules.task.service.review_viewer import ReviewViewer, ReviewViewerReader
from app.modules.task.service.workspace_parts import (
    get_output_settings_catalog,
    guideline_file_data,
    output_type_data,
)
from app.modules.task.work_states import RunType
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["ReviewWorkspaceService", "WantedUnit", "get_review_workspace_service"]


@dataclass(frozen=True, slots=True)
class WantedUnit:
    """What an address names, as it came.

    Attributes:
        item_id: The item, or ``None`` without one.
        annotator_id: The annotator's membership, or ``None`` without one.
    """

    item_id: str | None = field(repr=False)
    annotator_id: str | None = field(repr=False)


@dataclass(frozen=True, slots=True)
class _Found:
    """What an address leads to.

    Attributes:
        item: The item, by one of its slots.
        people: Everybody who holds or has submitted a slot of it.
        annotator: Whose work it is; ``None`` when nobody was asked for or has submitted.
    """

    item: ItemSlot
    people: Sequence[ItemAnnotator]
    annotator: ItemAnnotator | None

    @property
    def unit_id(self) -> uuid.UUID | None:
        """The unit; ``None`` when the annotator has not submitted anything."""
        whose = self.annotator
        return whose.slot_id if whose is not None and whose.submitted else None


def _as_id(value: str | None) -> uuid.UUID | None:
    """Return the ID an address names, or ``None`` when it is none."""
    try:
        return None if value is None else uuid.UUID(value)
    except ValueError:
        return None


def _annotator(membership_id: uuid.UUID, named: AnnotatorName) -> ReviewAnnotatorData:
    return ReviewAnnotatorData(annotator_id=membership_id, name=named.name, code=named.code)


def _group(group: GuidelineGroup, told: GroupGuideline | None) -> ReviewGuidelineGroupData:
    """Return the instructions of one group; it is there also when there are none."""
    text, assets = ("", ()) if told is None else (told.text, told.assets)
    return ReviewGuidelineGroupData(group=group, text=text, files=guideline_file_data(assets))


class ReviewWorkspaceService:
    """Answers for one granted reviewer; reads only.

    Args:
        db: The request's session; only read.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._db = db
        self._catalog = catalog
        self._tasks = AnnotationTaskRepository(db)
        self._viewers = ReviewViewerReader(db)
        self._items = ReviewViewerRepository(db)
        self._shares = ReviewerShareRepository(db)
        self._guidelines = ReviewGuidelineRepository(db)
        self._prepared = SearchTextRepository(db)
        self._texts = ItemTextReader(db)
        self._unit = ReviewUnitReader(db, catalog=catalog)

    async def open(
        self, grant: AccessGrant, run_type: RunType, wanted: WantedUnit, locale: str
    ) -> ReviewWorkspaceData:
        """Return the frame and the unit to open.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage; it may not have started.
            wanted: What the address names; anything that cannot be opened counts as nothing.
            locale: The request's language, for the output types' names.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ReviewOwnItemPendingError: The caller still has to annotate the wanted item himself, or
                every item he has a unit of.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        counts = ShareCounts(0, 0)
        guideline: RunGuideline | None = None
        current: ReviewCurrentUnitData | None = None
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                item = await self._wanted_item(run_id, grant.principal.user_id, wanted)
                viewer = await self._viewers.viewer(
                    row.task_id, grant.principal.user_id, row.membership_id
                )
                counts = await self._shares.counts(viewer, run_id)
                guideline = await self._guidelines.of_run(run_id)
                named = await self._named(row, run_id, viewer, item, wanted)
                current = await self._current(row, run_id, viewer, named, counts)
        return ReviewWorkspaceData(
            task_name=row.name,
            output_types=output_type_data(
                frozen_settings(row), row.config_version_id, self._catalog, locale
            ),
            item_names=frozen_settings(row).item_names,
            round_no=row.round_no if run_type == "dry_run" else None,
            unit_count=counts.units,
            submitted_count=counts.submitted,
            guideline_id=None if guideline is None else guideline.version_id,
            guideline_groups=[
                _group("annotator", None if guideline is None else guideline.annotator),
                _group("reviewer", None if guideline is None else guideline.reviewer),
            ],
            current=current,
        )

    async def units(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[ReviewWorkspaceUnitData]:
        """Return one page of the left column, in list order.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage; empty when it has not started.
            limit: The page size, at most 100.
            offset: How many of the caller's units to skip; past the end the page is empty.
            locale: The request's language, for the counts in a summary.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        total, rows = 0, list[ReviewWorkspaceUnitData]()
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                viewer = await self._viewers.viewer(
                    row.task_id, grant.principal.user_id, row.membership_id
                )
                total = (await self._shares.counts(viewer, run_id)).units
                if offset < total:
                    found = await self._shares.page(viewer, row.task_id, run_id, limit, offset)
                    rows = await self._rows(row, run_id, viewer, found, offset, locale)
        return PaginatedResponse[ReviewWorkspaceUnitData](
            items=rows, total=total, limit=limit, offset=offset
        )

    async def _rows(
        self,
        row: AnnotationTaskRow,
        run_id: uuid.UUID,
        viewer: ReviewViewer,
        units: Sequence[ReviewUnitRow],
        offset: int,
        locale: str,
    ) -> list[ReviewWorkspaceUnitData]:
        """Return the rows of a page; how many statements that takes does not depend on it."""
        items = {
            each.dataset_item_id: RunItem(each.dataset_item_id, each.list_position)
            for each in units
        }
        per_item = await self._shares.units_per_item(viewer, run_id, items)
        owed = await self._viewers.own_open_items(run_id, viewer.user_id, items)
        names = await annotator_names(self._db, await self._items.submitters(run_id, items))
        headers = await self._texts.unit_headers(
            frozen_settings(row),
            list(items.values()),
            locale,
            named=await self._is_named(row, [each.assignment_id for each in units]),
        )
        samples = {
            item_id: ReviewWorkspaceSampleData(
                dataset_item_id=item_id,
                sample_id=headers[item_id].label,
                unit_count=per_item[item_id],
                summary=headers[item_id].summary.text,
                turn_count=headers[item_id].summary.turn_count,
                speaker_count=headers[item_id].summary.speaker_count,
            )
            for item_id in items
        }
        return [
            ReviewWorkspaceUnitData(
                unit_id=each.assignment_id,
                position=position,
                annotator=_annotator(
                    each.annotator_membership_id,
                    names[each.dataset_item_id, each.annotator_membership_id],
                ),
                state=each.state,
                blocked=each.dataset_item_id in owed,
                sample=samples[each.dataset_item_id],
            )
            for position, each in enumerate(units, start=offset + 1)
        ]

    async def unit(
        self, grant: AccessGrant, run_type: RunType, unit_id: str
    ) -> ReviewWorkspaceUnitContentData:
        """Return one unit in full; it does not have to be the caller's.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage the unit belongs to.
            unit_id: The unit asked for, as it came.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                unit; the two are never told apart.
            ReviewOwnItemPendingError: The caller still has to annotate the item himself.
            RuntimeError: The item's stored content is broken; the message names none of it.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        wanted = _as_id(unit_id)
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if wanted is None or run_id is None:
                raise NotFoundError
            located = await self._viewers.locate(row, run_id, grant.principal.user_id, wanted)
            read = await self._unit.read(row, run_id, located)
        return await self._unit.told(row, read)

    async def _wanted_item(
        self, run_id: uuid.UUID, user_id: uuid.UUID, wanted: WantedUnit
    ) -> ItemSlot | None:
        """Return the item the address names when it is in the run, before anybody is looked for.

        Raises:
            ReviewOwnItemPendingError: The caller still has to annotate it himself.
        """
        item_id = _as_id(wanted.item_id)
        item = None if item_id is None else await self._items.first_slot(run_id, item_id)
        if item is not None and await self._viewers.own_open_items(run_id, user_id, [item.item_id]):
            raise ReviewOwnItemPendingError
        return item

    async def _current(
        self,
        row: AnnotationTaskRow,
        run_id: uuid.UUID,
        viewer: ReviewViewer,
        named: _Found | None,
        counts: ShareCounts,
    ) -> ReviewCurrentUnitData | None:
        """Return what to open: what the address names, else the first unit that can be opened.

        Raises:
            ReviewOwnItemPendingError: The caller has units and has to annotate every item first.
        """
        if named is not None:
            return await self._told(row, run_id, viewer, named)
        first = await self._shares.first_open(viewer, row.task_id, run_id, None)
        item = None if first is None else await self._items.slot(run_id, first)
        if item is not None:
            return await self._told(row, run_id, viewer, await self._whose(run_id, item))
        if counts.units:
            raise ReviewOwnItemPendingError
        return None

    async def _whose(self, run_id: uuid.UUID, item: ItemSlot) -> _Found:
        """Return the unit of a slot that is submitted."""
        people = await self._items.annotators(run_id, item.item_id)
        whose = next(each for each in people if each.slot_id == item.slot_id)
        return _Found(item, people, whose)

    async def _named(
        self,
        row: AnnotationTaskRow,
        run_id: uuid.UUID,
        viewer: ReviewViewer,
        item: ItemSlot | None,
        wanted: WantedUnit,
    ) -> _Found | None:
        """Return what the address leads to, or ``None`` when that is nothing to open."""
        if item is None:
            return None
        people = await self._items.annotators(run_id, item.item_id)
        if wanted.annotator_id is not None:
            annotator_id = _as_id(wanted.annotator_id)
            slot_id = next((e.slot_id for e in people if e.membership_id == annotator_id), None)
        elif any(each.submitted for each in people):
            slot_id = await self._shares.first_open(viewer, row.task_id, run_id, item.item_id)
        else:
            return _Found(item, people, None)
        whose = next((each for each in people if each.slot_id == slot_id), None)
        return None if whose is None else _Found(item, people, whose)

    async def _told(
        self, row: AnnotationTaskRow, run_id: uuid.UUID, viewer: ReviewViewer, found: _Found
    ) -> ReviewCurrentUnitData:
        """Return the response of what was found."""
        item, whose, unit_id = found.item, found.annotator, found.unit_id
        annotator = None
        if whose is not None:
            # Whoever submitted it, and the one asked for: that name is told by nobody else.
            named = {e.membership_id: e.user_id for e in found.people if e.submitted or e == whose}
            names = await annotator_names(self._db, {item.item_id: named})
            annotator = _annotator(whose.membership_id, names[item.item_id, whose.membership_id])
        branch = position = None
        if unit_id is None:
            branch = await self._viewers.branch(viewer, None)
        else:
            position = await self._shares.position_of(viewer, run_id, unit_id)
        sample_id = await self._texts.label(
            RunItem(item.item_id, item.position), named=await self._is_named(row, [item.slot_id])
        )
        return ReviewCurrentUnitData(
            unit_id=unit_id,
            branch=cast(Literal["empty", "off_roster"] | None, branch),
            dataset_item_id=item.item_id,
            sample_id=sample_id,
            annotator=annotator,
            position=position,
        )

    async def _is_named(self, row: AnnotationTaskRow, slots: Sequence[uuid.UUID]) -> bool:
        """Return whether items are called by their ``id``: all of them or none.

        It was decided for the whole dataset version when the task was published. Items that were
        not prepared show their place, as in the annotation list, and the log says what to do.
        """
        named = (await self._prepared.named_by_id(row.config_version_id, slots)).values()
        missing = sum(each is None for each in named)
        if missing:
            report_missing(row.config_version_id, missing)
        return all(named)


def get_review_workspace_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> ReviewWorkspaceService:
    """FastAPI dependency: a ``ReviewWorkspaceService`` over the request's session."""
    return ReviewWorkspaceService(db, catalog=WorkspaceCatalog(types, settings))
