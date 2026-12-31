"""What a project leader reads of the exceptions of a task (spec 04-02 §例外處置畫面的外殼).

Every answer is one ``read_snapshot``, in which the task and the role are looked up again. Which
items are left and in which order is said by ``repository/exceptions.py`` alone, and how many by the
count that member management and the overview show. A row says which item it is and not whose side
has it. Of an item he still has to annotate himself neither side is even read. Nothing here tells of
ground truth, of a split or of a review nobody sent (Hard Rule 6), and nothing is written.
"""

import asyncio
import uuid
from collections.abc import Collection, Mapping, Sequence
from typing import Annotated, Any, cast

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.schemas import PaginatedResponse
from app.modules.task.dispute_items import DisputeItem
from app.modules.task.errors import ExceptionAlreadyResolvedError
from app.modules.task.item_summary import RunItem
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import AnnotationTaskRow
from app.modules.task.repository.exceptions import (
    ExceptionRepository,
    ExceptionRow,
    LocatedException,
    UnitPeople,
)
from app.modules.task.repository.review_guidelines import ReviewGuidelineRepository
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.repository.rulings import RulingCounts
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.schemas.annotation_answers import AnswerValue
from app.modules.task.schemas.exceptions import (
    CustomAnswerOfferData,
    ExceptionDisputeData,
    ExceptionItemContentData,
    ExceptionItemData,
    ExceptionPersonData,
    ExceptionRulerData,
    ExceptionWorkspaceData,
    SettledCustomData,
)
from app.modules.task.schemas.review_workspace import ReviewAnnotatorData, ReviewedOutputData
from app.modules.task.service.annotation_tasks import frozen_settings
from app.modules.task.service.exception_unit import ExceptionUnit, ExceptionUnitReader
from app.modules.task.service.exception_viewer import ExceptionViewerReader
from app.modules.task.service.item_search import shows_ids
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.service.member_directory import AnnotatorName, annotator_names
from app.modules.task.service.review_guideline import guideline_groups_data
from app.modules.task.service.ruling_data import arbitration_data, outcome_of, ruling_role
from app.modules.task.service.unit_rulings import DisputedUnit, UnitRulingReader
from app.modules.task.service.workspace_parts import (
    field_data,
    get_output_settings_catalog,
    output_type_data,
)
from app.modules.task.work_states import RunType
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["ExceptionItemService", "get_exception_item_service", "person_data"]


def _named(item: DisputeItem) -> AnswerValue:
    """Return which item it is, in the shape of an answer; ``None`` when that is the whole type."""
    if item.is_whole:
        return None
    side = item.annotator if item.annotator.value is not None else item.reviewer
    # Published as one of the shapes, and given back as it is.
    return cast(AnswerValue, side.value)


def person_data(named: AnnotatorName) -> ExceptionPersonData:
    """Return somebody by name as a project leader reads it, and never by Email."""
    is_deleted = named.name is None
    return ExceptionPersonData(
        name=named.name,
        short_code=None if is_deleted else named.code,
        deleted_code=named.code if is_deleted else None,
    )


class ExceptionItemService:
    """Answers for one granted project leader; reads only.

    Args:
        db: The request's session; only read.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._db = db
        self._catalog = catalog
        self._leaders = ExceptionViewerReader(db)
        self._exceptions = ExceptionRepository(db)
        self._counts = RulingCounts(db)
        self._guidelines = ReviewGuidelineRepository(db)
        self._viewers = ReviewViewerRepository(db)
        self._prepared = SearchTextRepository(db)
        self._texts = ItemTextReader(db)
        self._disputes = UnitRulingReader(db, catalog=catalog)
        self._units = ExceptionUnitReader(db, catalog=catalog)

    async def frame(
        self, grant: AccessGrant, run_type: RunType, locale: str
    ) -> ExceptionWorkspaceData:
        """Return the settings, the instructions and where to begin.

        Args:
            grant: The grant of a project leader.
            run_type: The stage.
            locale: The request's language, for the output types' names.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no run.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row, run_id = await self._leaders.stage(grant, run_type)
            guideline = await self._guidelines.of_run(run_id)
            pending = await self._counts.open_exceptions([run_id])
            first = await self._exceptions.next_open(run_id, grant.principal.user_id)
        settings = frozen_settings(row)
        return ExceptionWorkspaceData(
            task_name=row.name,
            run_type=run_type,
            round_no=row.round_no if run_type == "dry_run" else None,
            output_types=output_type_data(settings, row.config_version_id, self._catalog, locale),
            item_names=settings.item_names,
            guideline_id=guideline.version_id,
            guideline_groups=guideline_groups_data(guideline),
            pending_count=pending,
            first_id=first.id,
        )

    async def page(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[ExceptionItemData]:
        """Return one page of what is left to resolve, in the list's order.

        Args:
            grant: The grant of a project leader.
            run_type: The stage.
            limit: The page size, at most 100.
            offset: How many rows to skip; past the end the page is empty.
            locale: The request's language, for the counts in a summary.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no run.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row, run_id = await self._leaders.stage(grant, run_type)
            total = await self._counts.open_exceptions([run_id])
            rows = await self._exceptions.page(run_id, limit, offset) if offset < total else []
            owed = await self._viewers.own_open_items(
                run_id, grant.principal.user_id, {each.dataset_item_id for each in rows}
            )
            units = {each.assignment_id for each in rows if each.dataset_item_id not in owed}
            disputes = await self._disputes.read_disputes(row, run_id, sorted(units))
            names = await annotator_names(
                self._db,
                await self._viewers.submitters(run_id, {each.dataset_item_id for each in rows}),
            )
            headers = await self._texts.unit_headers(
                frozen_settings(row),
                [RunItem(each.dataset_item_id, each.list_position) for each in rows],
                locale,
                named=await self._shows_ids(row, [each.assignment_id for each in rows]),
            )
        items = await asyncio.to_thread(self._items_of, disputes)
        return PaginatedResponse[ExceptionItemData](
            items=[
                ExceptionItemData(
                    exception_id=each.id,
                    unit_id=each.assignment_id,
                    dataset_item_id=each.dataset_item_id,
                    sample_id=headers[each.dataset_item_id].label,
                    position=number,
                    summary=headers[each.dataset_item_id].summary.text,
                    item_exception_count=each.of_item,
                    annotator=_annotator(each, names),
                    output_type=each.output_key,
                    item=None
                    if each.dataset_item_id in owed
                    else _named(items[each.assignment_id][each.item_no - 1]),
                    is_blocked=each.dataset_item_id in owed,
                )
                for number, each in enumerate(rows, start=offset + 1)
            ],
            total=total,
            limit=limit,
            offset=offset,
        )

    def _items_of(self, units: Collection[DisputedUnit]) -> dict[uuid.UUID, Sequence[DisputeItem]]:
        """Return the items in dispute of each unit; it can be slow."""
        return {
            each.assignment_id: self._disputes.worked_out(each).disputes.items for each in units
        }

    async def item(
        self, grant: AccessGrant, run_type: RunType, exception_id: str
    ) -> ExceptionItemContentData:
        """Return one item that is left to resolve, with everything of its unit.

        Args:
            grant: The grant of a project leader.
            run_type: The stage.
            exception_id: The item, as it came.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                item; the two are never told apart.
            ReviewOwnItemPendingError: He still has to annotate the item of the dataset himself.
            ExceptionAlreadyResolvedError: Somebody has resolved it.
            RuntimeError: The item's stored content is broken; the message names none of it.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row, run_id = await self._leaders.stage(grant, run_type)
            located = await self._leaders.locate(run_id, grant.principal.user_id, exception_id)
            if not located.is_open:
                raise ExceptionAlreadyResolvedError
            read = await self._units.read(row, run_id, located)
            position = await self._exceptions.position_of(run_id, located.id)
            people = await self._exceptions.people(located.id)
            named = await self._names(run_id, located, people)
            sample_id = await self._texts.label(
                RunItem(located.dataset_item_id, located.list_position),
                named=await self._shows_ids(row, [located.assignment_id]),
            )
        unit = await asyncio.to_thread(self._units.worked_out, read)
        ruler, ruled_as = named[people.ruler], unit.rulings.votes[unit.number].ruled_as
        return await asyncio.to_thread(
            _content,
            unit,
            located,
            run_type,
            position=position,
            sample_id=sample_id,
            annotator=named[people.annotator],
            reviewer=named[people.reviewer],
            ruler=ExceptionRulerData(
                **ruler.model_dump(), role=ruling_role(ruled_as), ruled_as=ruled_as
            ),
        )

    async def _names(
        self, run_id: uuid.UUID, located: LocatedException, people: UnitPeople
    ) -> Mapping[uuid.UUID, ExceptionPersonData]:
        """Return what each of the three is called; two of one name on the item are told apart."""
        item_id = located.dataset_item_id
        submitters = (await self._viewers.submitters(run_id, [item_id])).get(item_id, {})
        found = await annotator_names(self._db, {item_id: {**submitters, **people.users}})
        return {member: person_data(found[item_id, member]) for member in people.users}

    async def _shows_ids(self, row: AnnotationTaskRow, slots: Sequence[uuid.UUID]) -> bool:
        return await shows_ids(self._prepared, row.config_version_id, slots)


def _annotator(
    row: ExceptionRow, names: Mapping[tuple[uuid.UUID, uuid.UUID], AnnotatorName]
) -> ReviewAnnotatorData:
    named = names[row.dataset_item_id, row.annotator_membership_id]
    return ReviewAnnotatorData(
        annotator_id=row.annotator_membership_id, name=named.name, code=named.code
    )


def _content(
    unit: ExceptionUnit,
    located: LocatedException,
    run_type: RunType,
    *,
    position: int,
    sample_id: str,
    annotator: ExceptionPersonData,
    reviewer: ExceptionPersonData,
    ruler: ExceptionRulerData,
) -> ExceptionItemContentData:
    """Return the response; it can be slow."""
    rulings, now = unit.rulings, unit.rulings.standing()
    disputes, refusal = arbitration_data(rulings), unit.custom_refusal(run_type)
    return ExceptionItemContentData(
        exception_id=located.id,
        unit_id=located.assignment_id,
        dataset_item_id=located.dataset_item_id,
        sample_id=sample_id,
        position=position,
        item=field_data(unit.fields),
        answer=[
            ReviewedOutputData(
                output_type=each["kind"],
                value=each["value"],
                bypassed=each["bypassed"],
                bypass_reason=each["bypass_reason"],
                answer_mark=None,
            )
            for each in rulings.annotator
        ],
        annotator=annotator,
        reviewer=reviewer,
        ruler=ruler,
        ruling_reason=rulings.votes[unit.number].reason,
        resolution_revision=rulings.revision,
        open_item=unit.number,
        items=[
            ExceptionDisputeData(
                output_type=each.output_type,
                is_whole=each.is_whole,
                annotator=each.annotator,
                reviewer=each.reviewer,
                reviewer_decision=each.reviewer_decision,
                reviewer_reason=each.reviewer_reason,
                outcome=outcome_of(choice),
            )
            for each, choice in zip(disputes.items, now.choices, strict=True)
        ],
        agreed_relations=disputes.agreed_relations,
        settled_custom=[
            SettledCustomData(output_type=kind, value=output["value"], bypassed=output["bypassed"])
            for kind, output in now.resolved.customs.items()
        ],
        connectable_entities=None if refusal is not None else _marks(unit),
        custom_answer=CustomAnswerOfferData(is_offered=refusal is None, refused_because=refusal),
    )


def _marks(unit: ExceptionUnit) -> list[Any] | None:
    found = unit.connectable()
    return None if found is None else list(found)


def get_exception_item_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> ExceptionItemService:
    """FastAPI dependency: an ``ExceptionItemService`` over the request's session."""
    return ExceptionItemService(db, catalog=WorkspaceCatalog(types, settings))
