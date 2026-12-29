"""What a reviewer reads of a whole task (spec 04-01 §審核員的任務摘要; reviewer-list-summary).

``ReviewSummaryReader`` says how far the reviews of some tasks are, whoever does them. The list
shows one of them and the dashboard will show many (#736), so both go by it. The counts of the units
and of the slots are the ones a round ends by, and ``round_agreement`` alone judges an agreement.
Every read looks whether each submission has its unit: without that check a summary would count too
few, and could even say "completed".

Each answer of the service is one ``read_snapshot``, in which the task and the role are looked up
again, and says which run it is about: another request may have seen the run before. Nothing here
tells whom a unit belongs to, who has not submitted yet or anything of the test set (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.modules.task.agreement_targets import effective_targets
from app.modules.task.item_summary import RunItem
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    ReviewUnitRepository,
    RunProgressRepository,
    SlotCounts,
    TrialRoundRepository,
    UnitStateCounts,
)
from app.modules.task.repository.search_texts import SearchTextRepository
from app.modules.task.repository.unsubmitted_items import (
    ItemCounts,
    UnsubmittedItem,
    UnsubmittedItemRepository,
)
from app.modules.task.review_summary_rules import (
    SummaryAgreement,
    coverage_rate,
    is_completed,
    summary_agreement,
)
from app.modules.task.schemas.review_submission import ReviewActionableData
from app.modules.task.schemas.review_summary import (
    ReviewQuickEntryData,
    ReviewSummaryAgreementData,
    ReviewSummaryData,
    UnsubmittedItemData,
    UnsubmittedItemPageData,
)
from app.modules.task.service.annotation_tasks import (
    find_granted_task,
    shown_round,
    stage_now,
)
from app.modules.task.service.item_search import shows_ids
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.service.review_actionable import ReviewActionableReader
from app.modules.task.service.review_progress import require_every_unit
from app.modules.task.service.review_viewer import ReviewViewerReader
from app.modules.task.work_states import RunType

__all__ = [
    "ReviewSummary",
    "ReviewSummaryReader",
    "ReviewSummaryService",
    "get_review_summary_service",
]

_NO_SLOTS = SlotCounts(unassigned=0, unsubmitted=0, submitted=0)


@dataclass(frozen=True, slots=True)
class ReviewSummary:
    """How far the reviews of one stage of a task are.

    Attributes:
        run_type: The stage.
        run_id: Its run; ``None`` when the current cycle has none, and then all numbers are 0.
        units: Its review units by state.
        coverage_rate: Which part of them is not pending any more, in percent.
        is_completed: Whether everything is submitted and finalized.
        agreement: ``None`` when no output type of the task is measured.
    """

    run_type: RunType
    run_id: uuid.UUID | None
    units: UnitStateCounts
    coverage_rate: Decimal
    is_completed: bool
    agreement: SummaryAgreement | None


class ReviewSummaryReader:
    """Counts what is reviewed of some tasks; reads only, in the caller's snapshot.

    Args:
        db: The caller's session.
        catalog: The platform's output types, for which of them have a threshold.
    """

    def __init__(self, db: AsyncSession, *, catalog: OutputTypeCatalog) -> None:
        self._catalog = catalog
        self._units = ReviewUnitRepository(db)
        self._slots = RunProgressRepository(db)
        self._rounds = TrialRoundRepository(db)

    async def read(
        self, tasks: Sequence[AnnotationTaskRow], run_type: RunType | None
    ) -> Mapping[uuid.UUID, ReviewSummary]:
        """Return the summary of each task.

        The units of all of them are counted with one statement, after the slots: somebody who
        submits in between is never missing a unit then.

        Args:
            tasks: The tasks, as somebody who may see these numbers sees them.
            run_type: The stage, or ``None`` for the one each task is in.

        Raises:
            LookupError: A submission has no review unit, or a round lacks what its publication
                froze. The data is broken, and no number is given instead.
            Exception: Whatever a read raises, unchanged.
        """
        stages = {row.task_id: run_type or stage_now(row) for row in tasks}
        slots: dict[uuid.UUID, SlotCounts] = {}
        for row in tasks:
            run_id = row.run_id(stages[row.task_id])
            if run_id is not None:
                slots[run_id] = await self._slots.slot_counts(row.task_id, run_id) or _NO_SLOTS
        units = await self._units.state_counts(slots)
        found = {}
        for row in tasks:
            stage = stages[row.task_id]
            run_id = row.run_id(stage)
            counted, work = UnitStateCounts(0, 0, 0), _NO_SLOTS
            if run_id is not None:
                counted, work = units[run_id], slots[run_id]
                require_every_unit(counted, work.submitted)
            found[row.task_id] = ReviewSummary(
                run_type=stage,
                run_id=run_id,
                units=counted,
                coverage_rate=coverage_rate(units=counted.total, pending=counted.pending),
                is_completed=is_completed(
                    units=counted.total,
                    pending=counted.pending,
                    disputed=counted.disputed,
                    open_slots=work.unassigned + work.unsubmitted,
                ),
                agreement=await self._agreement(row),
            )
        return found

    async def _agreement(self, row: AnnotationTaskRow) -> SummaryAgreement | None:
        """Return the agreement of the current cycle, which both stages show."""
        targets = effective_targets(
            self._catalog, [str(key) for key in row.settings["outputs"]], {}
        )
        rounds = await self._rounds.rounds(row.task_id) if row.is_current else []
        return summary_agreement(
            targets, [each for each in rounds if each.cycle.cycle_no == row.cycle_no]
        )


def _agreement_data(agreement: SummaryAgreement | None) -> ReviewSummaryAgreementData | None:
    if agreement is None:
        return None
    return ReviewSummaryAgreementData(
        kind=agreement.kind,
        value=agreement.value,
        met_count=agreement.met_count,
        threshold_count=agreement.threshold_count,
    )


class ReviewSummaryService:
    """Answers for one granted reviewer; reads only.

    Args:
        db: The request's session; only read.
        catalog: The platform's output types.
    """

    def __init__(self, db: AsyncSession, *, catalog: OutputTypeCatalog) -> None:
        self._db = db
        self._tasks = AnnotationTaskRepository(db)
        self._summaries = ReviewSummaryReader(db, catalog=catalog)
        self._items = UnsubmittedItemRepository(db)
        self._prepared = SearchTextRepository(db)
        self._texts = ItemTextReader(db)
        self._viewers = ReviewViewerReader(db)
        self._actionable = ReviewActionableReader(db)

    async def summary(self, grant: AccessGrant, run_type: RunType) -> ReviewSummaryData:
        """Return how far the reviews of a stage are, whoever does them.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage; without a run every number is 0.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            LookupError: As ``ReviewSummaryReader.read`` raises it; a server fault.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            summary = (await self._summaries.read([row], run_type))[row.task_id]
            items = await self._item_counts(summary.run_id)
        cycle_no, round_no = shown_round(row, run_type)
        return ReviewSummaryData(
            run_type=run_type,
            cycle_no=cycle_no,
            round_no=round_no,
            run_id=summary.run_id,
            item_count=items.items,
            unit_count=summary.units.total,
            pending_count=summary.units.pending,
            disputed_count=summary.units.disputed,
            coverage_rate=float(summary.coverage_rate),
            is_completed=summary.is_completed,
            unsubmitted_item_count=items.unsubmitted,
            agreement=_agreement_data(summary.agreement),
        )

    async def _item_counts(self, run_id: uuid.UUID | None) -> ItemCounts:
        return ItemCounts(0, 0) if run_id is None else await self._items.counts(run_id)

    async def unsubmitted(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int
    ) -> UnsubmittedItemPageData:
        """Return one page of the items of a stage nobody has submitted yet, in list order.

        They are named as the list names its rows. That a submission lacks its unit is not looked
        for: the summary has failed then, and nobody shows this without it.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage; without a run there are none.
            limit: The page size, at most 100.
            offset: How many of them to skip; past the end the page is empty.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        found: Sequence[UnsubmittedItem] = ()
        labels: Mapping[uuid.UUID, str] = {}
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            total = (await self._item_counts(run_id)).unsubmitted
            if run_id is not None and offset < total:
                found = await self._items.page(run_id, limit, offset)
                named = await shows_ids(
                    self._prepared, row.config_version_id, [each.slot_id for each in found]
                )
                items = [RunItem(each.item_id, each.position) for each in found]
                labels = await self._texts.labels(items, named=named)
        return UnsubmittedItemPageData(
            items=[
                UnsubmittedItemData(dataset_item_id=each.item_id, sample_id=labels[each.item_id])
                for each in found
            ],
            total=total,
            limit=limit,
            offset=offset,
            run_id=run_id,
        )

    async def next_unit(self, grant: AccessGrant, run_type: RunType) -> ReviewQuickEntryData:
        """Return the first unit of a stage the caller can review now, whatever his list shows.

        Args:
            grant: The grant of a reviewer.
            run_type: The stage; without a run there is nothing to review.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        actionable = ReviewActionableData(count=0, has_blocked=False, next=None)
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                viewer = await self._viewers.viewer(
                    row.task_id, grant.principal.user_id, row.membership_id
                )
                actionable = await self._actionable.read(viewer, row.task_id, run_id)
        return ReviewQuickEntryData(reviewer_id=row.membership_id, actionable=actionable)


def get_review_summary_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> ReviewSummaryService:
    """FastAPI dependency: a ``ReviewSummaryService`` over the request's session."""
    return ReviewSummaryService(db, catalog=catalog)
