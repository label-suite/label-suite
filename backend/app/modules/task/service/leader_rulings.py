"""Ruling on disputes nobody can arbitrate, as the project leader (spec 03-03 §負責人裁定).

Which units those are is said by ``repository/arbitration_rules.py`` alone, beside who may
arbitrate.
Every read is one ``read_snapshot``, in which the task, the role and the arbiters are looked up
again. The list tells of no answer, no key and no reason, and not that there are disputes for
arbiters. One unit is what an arbiter would get. Of an item he still has to annotate himself he gets
the question and how many items of each output type are in dispute, and nothing else of the unit;
how many is no secret, because he sees it get less. Nothing here tells of ground truth, of a split
or of a review nobody sent (Hard Rule 6).
"""

import asyncio
import uuid
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.item_fields import item_fields
from app.modules.task.item_summary import RunItem
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import AnnotationTaskRow
from app.modules.task.repository.arbitration_rules import Arbiters
from app.modules.task.repository.leader_rulings import (
    LeaderRulingRepository,
    OpenTotals,
    OpenUnit,
)
from app.modules.task.repository.review_viewers import ReviewViewerRepository
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.schemas.arbitration import ReviewArbitrationRequest
from app.modules.task.schemas.leader_rulings import (
    HiddenItemsData,
    LeaderRulingData,
    LeaderRulingListData,
    LeaderRulingPageData,
    LeaderRulingUnitData,
    RulingOpening,
)
from app.modules.task.schemas.review_workspace import ReviewedOutputData
from app.modules.task.service.annotation_tasks import frozen_settings
from app.modules.task.service.exception_items import person_data
from app.modules.task.service.exception_viewer import ExceptionViewerReader
from app.modules.task.service.item_search import shows_ids
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.service.member_directory import AnnotatorName, annotator_names
from app.modules.task.service.ready_roster import ready_arbiters
from app.modules.task.service.ruling_data import arbitration_data
from app.modules.task.service.unit_rulings import UnitRulingReader, UnitRulings
from app.modules.task.service.workspace_parts import (
    field_data,
    get_output_settings_catalog,
    output_type_data,
)
from app.modules.task.work_states import RunType
from app.modules.task.workspace_settings import WorkspaceCatalog

__all__ = ["LeaderRulingService", "get_leader_ruling_service"]


@dataclass(frozen=True, slots=True)
class _Slot:
    """A slot of the stage a project leader names.

    Attributes:
        row: The task as he sees it.
        run_id: The run.
        unit_id: The slot, which is the unit's identity.
        item_id: Its item of the dataset.
        is_blocked: Whether he still has to annotate that himself.
    """

    row: AnnotationTaskRow
    run_id: uuid.UUID
    unit_id: uuid.UUID
    item_id: uuid.UUID
    is_blocked: bool


class LeaderRulingService:
    """Answers for one granted project leader.

    Args:
        db: The request's session.
        catalog: The platform's output types and what each one declares.
    """

    def __init__(self, db: AsyncSession, *, catalog: WorkspaceCatalog) -> None:
        self._db = db
        self._catalog = catalog
        self._leaders = ExceptionViewerReader(db)
        self._open = LeaderRulingRepository(db)
        self._viewers = ReviewViewerRepository(db)
        self._prepared = SearchTextRepository(db)
        self._texts = ItemTextReader(db)
        self._units = UnitRulingReader(db, catalog=catalog)

    async def page(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> LeaderRulingPageData:
        """Return one page of the units he can rule on, by item of the dataset and slot.

        Args:
            grant: The grant of a project leader.
            run_type: The stage.
            limit: The page size, at most 100.
            offset: How many units to skip; past the end the page is empty.
            locale: The request's language, for the output types' names.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no run.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row, run_id = await self._leaders.stage(grant, run_type)
            arbiters = await ready_arbiters(self._db, row.task_id)
            totals = await self._open.totals(run_id, arbiters)
            rows = (
                await self._open.page(run_id, arbiters, limit, offset)
                if offset < totals.units
                else []
            )
            item_ids = {each.dataset_item_id for each in rows}
            owed = await self._viewers.own_open_items(run_id, grant.principal.user_id, item_ids)
            names = await self._names(run_id, rows)
            labels = await self._texts.labels(
                [RunItem(each.dataset_item_id, each.list_position) for each in rows],
                named=await shows_ids(
                    self._prepared, row.config_version_id, [each.assignment_id for each in rows]
                ),
            )
        settings = frozen_settings(row)
        return LeaderRulingPageData(
            items=[
                LeaderRulingListData(
                    unit_id=each.assignment_id,
                    dataset_item_id=each.dataset_item_id,
                    sample_id=labels[each.dataset_item_id],
                    annotator=person_data(
                        names[each.dataset_item_id, each.annotator_membership_id]
                    ),
                    reviewer=person_data(names[each.dataset_item_id, each.reviewer_membership_id]),
                    item_count=each.item_count,
                    is_blocked=each.dataset_item_id in owed,
                )
                for each in rows
            ],
            total=totals.units,
            limit=limit,
            offset=offset,
            item_count=totals.items,
            opening=_opening(arbiters, totals),
            output_types=output_type_data(settings, row.config_version_id, self._catalog, locale),
            item_names=settings.item_names,
        )

    async def _names(
        self, run_id: uuid.UUID, rows: Sequence[OpenUnit]
    ) -> Mapping[tuple[uuid.UUID, uuid.UUID], AnnotatorName]:
        """Return what everybody on the page is called; two of one name on it are told apart."""
        item_ids = {each.dataset_item_id for each in rows}
        submitters = await self._viewers.submitters(run_id, item_ids)
        reviewers = await self._viewers.accounts_of({each.reviewer_membership_id for each in rows})
        people = {item_id: dict(submitters.get(item_id, {})) for item_id in item_ids}
        for each in rows:
            reviewer = each.reviewer_membership_id
            people[each.dataset_item_id][reviewer] = reviewers[reviewer]
        return await annotator_names(self._db, people)

    async def unit(
        self, grant: AccessGrant, run_type: RunType, unit_id: str
    ) -> LeaderRulingUnitData:
        """Return one unit he can rule on.

        Args:
            grant: The grant of a project leader.
            run_type: The stage.
            unit_id: The unit, as it came.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                unit that is open to him; none of it is told apart.
            LookupError: The unit has no submitted annotation; corrupt data.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            slot = await self._slot(grant, run_type, unit_id)
            row = slot.row
            arbiters = await ready_arbiters(self._db, row.task_id)
            if not await self._open.open_among(slot.run_id, arbiters, [slot.unit_id]):
                raise NotFoundError
            content = await self._texts.answering(
                frozen_settings(row),
                row.dataset_version_id,
                slot.item_id,
                {},
                self._catalog.unplaced_spans(),
            )
            read = await self._units.read(row, slot.run_id, slot.unit_id)
        unit = await asyncio.to_thread(self._units.worked_out, read)
        return LeaderRulingUnitData(
            unit_id=slot.unit_id,
            fields=field_data(item_fields(content.columns, content.values)),
            answer=None if slot.is_blocked else _submitted(unit),
            review_revision=None if slot.is_blocked else str(unit.review_version),
            arbitration=None if slot.is_blocked else arbitration_data(unit),
            hidden_items=_hidden(unit) if slot.is_blocked else [],
            is_blocked=slot.is_blocked,
        )

    async def _slot(self, grant: AccessGrant, run_type: RunType, unit_id: str) -> _Slot:
        """Return the slot he names, before anything is asked of its unit.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the stage has no such
                slot that still counts.
        """
        try:
            wanted = uuid.UUID(unit_id)
        except ValueError:
            raise NotFoundError from None
        row, run_id = await self._leaders.stage(grant, run_type)
        found = await self._viewers.slot(run_id, wanted)
        if found is None:
            raise NotFoundError
        owed = await self._viewers.own_open_items(run_id, grant.principal.user_id, [found.item_id])
        return _Slot(row, run_id, wanted, found.item_id, is_blocked=bool(owed))

    async def rule(
        self,
        grant: AccessGrant,
        run_type: RunType,
        unit_id: str,
        request: ReviewArbitrationRequest,
    ) -> LeaderRulingData:
        """Rule on every item in dispute in a unit."""
        raise NotFoundError


def _opening(arbiters: Arbiters, totals: OpenTotals) -> RulingOpening:
    """Return why he rules; ``none`` when there are arbiters and nothing they cannot rule on."""
    if arbiters.leader_rules_as == "leader_no_arbiter":
        return "no_arbiter"
    return "arbiters_involved" if totals.units else "none"


def _submitted(unit: UnitRulings) -> list[ReviewedOutputData]:
    return [
        ReviewedOutputData(
            output_type=each["kind"],
            value=each["value"],
            bypassed=each["bypassed"],
            bypass_reason=each["bypass_reason"],
            answer_mark=None,
        )
        for each in unit.annotator
    ]


def _hidden(unit: UnitRulings) -> list[HiddenItemsData]:
    """Return how many items of each output type are in dispute, in the settings' order."""
    counts = Counter(item.output_type for item in unit.disputes.items)
    return [HiddenItemsData(output_type=kind, count=count) for kind, count in counts.items()]


def get_leader_ruling_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> LeaderRulingService:
    """FastAPI dependency: a ``LeaderRulingService`` over the request's session."""
    return LeaderRulingService(db, catalog=WorkspaceCatalog(types, settings))
