"""Reading a task's overview (spec 03-03 §概覽; system-design §讀取).

``TaskOverviewService.get`` runs after ``require_permission(task.detail.view)`` has granted
the request. The round numbers come from the same repository read as the task header's, and
what can be published from the same ``conditions`` the publication refuses with. What can be
published is for the task's project leaders: the service decides from the grant's roles and
gives everyone else ``None``, and does the same with what is left of the run in progress: the
numbers and conditions that end a round or complete the task. The agreement of a round is
judged by ``round_agreement``; only the output types' names follow the request's language. The
counts come from the rounds, never from the drawn items, so the number of statements does not
grow with either. It only reads, and reads everything from one ``read_snapshot``, so a
publication, a round that ends or a cycle that closes meanwhile is seen whole or not at all.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import asdict, replace
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.publication_checks import PublicationFacts, conditions, publication_kinds
from app.modules.task.repository import (
    CurrentCycle,
    CycleRow,
    LatestRound,
    TaskSettingsRepository,
    TaskSettingsRow,
    TrialRoundRepository,
    TrialRoundRow,
)
from app.modules.task.round_agreement import round_agreement
from app.modules.task.run_progress import (
    ProgressCondition,
    RunProgress,
    official_conditions,
    review_data_exists,
    trial_conditions,
)
from app.modules.task.schemas import (
    CycleCloseReason,
    ProgressConditionKey,
    RoundIaaStatus,
    TaskOutputAgreementData,
    TaskOverviewData,
    TaskProgressConditionData,
    TaskPublicationConditionData,
    TaskPublicationOptionData,
    TaskRoundAgreementData,
    TaskRunCycleData,
    TaskRunProgressData,
    TaskTrialRoundData,
)
from app.modules.task.service.dataset_sources import get_dataset_item_source
from app.modules.task.service.publication_facts import PublicationFactsReader
from app.modules.task.service.run_progress_reader import RunProgressReader, running_run
from app.modules.task.statuses import TaskStatus, as_task_status
from app.modules.task.work_states import RunType

__all__ = ["TaskOverviewService", "get_task_overview_service"]


_CLOSE_REASONS: Mapping[str, CycleCloseReason] = {
    "rejected": "returned_to_draft",
    "completed": "completed",
}
"""How the overview names each stored ``close_reason``."""

_REVIEW_KEYS: frozenset[ProgressConditionKey] = frozenset({"reviewsFinalized", "disputesResolved"})
"""The conditions that say nothing before the run's first submission."""


def _has_value(result: Mapping[str, Any] | None) -> bool:
    entries = [] if result is None else result.get("per_output") or []
    return any(entry.get("status") == "computed" for entry in entries)


def _iaa_status(row: TrialRoundRow) -> RoundIaaStatus | None:
    """Return how far the round's agreement is; ``None`` until the round has ended."""
    if row.completed_at is None:
        return None
    if row.iaa_status == "done":
        return "computed" if _has_value(row.result) else "uncomputable"
    return "failed" if row.iaa_status == "failed" else "pending"


def _cycles(rows: Iterable[CycleRow]) -> list[TaskRunCycleData]:
    """Return each cycle once, in the order of ``rows``."""
    return [
        TaskRunCycleData(
            cycle_no=row.cycle_no,
            closed_at=row.closed_at,
            close_reason=None if row.close_reason is None else _CLOSE_REASONS[row.close_reason],
            rejection_reason=row.rejection_reason if row.close_reason == "rejected" else None,
        )
        for row in dict.fromkeys(rows)
    ]


def _shown(
    listed: Sequence[ProgressCondition], progress: RunProgress | None
) -> list[ProgressCondition]:
    """Return the conditions as shown: nothing to review yet is unknown, not done.

    The completion check still counts these as they are. The two never disagree on the whole,
    because some work is not submitted then.
    """
    if progress is None or review_data_exists(progress):
        return list(listed)
    return [
        replace(condition, met=False, actual=None) if condition.key in _REVIEW_KEYS else condition
        for condition in listed
    ]


def _progress_data(listed: Sequence[ProgressCondition]) -> TaskRunProgressData:
    return TaskRunProgressData(
        can_complete=all(condition.met for condition in listed),
        conditions=[
            TaskProgressConditionData(key=condition.key, met=condition.met, actual=condition.actual)
            for condition in listed
        ],
    )


def _next_round_no(status: TaskStatus, latest: int | None) -> int | None:
    if status == "draft":
        return 1
    if status in ("dry_run_in_progress", "waiting_iaa_confirmation"):
        return (latest or 0) + 1
    return None


def _option(
    kind: RunType, facts: PublicationFacts, round_no: int | None, *, single_annotator: bool
) -> TaskPublicationOptionData:
    listed = conditions(kind, facts)
    later_round = kind == "dry_run" and round_no is not None and round_no > 1
    return TaskPublicationOptionData(
        kind=kind,
        item_count=facts.sampling_value if kind == "dry_run" else facts.pool,
        revision_notes_required=later_round,
        arbiter_missing=not facts.arbiter_listed,
        unselected_reviewer_count=facts.unselected_reviewers,
        single_annotator=single_annotator,
        can_publish=all(condition.met for condition in listed),
        conditions=[
            TaskPublicationConditionData(
                key=condition.key,
                met=condition.met,
                required=condition.required,
                actual=condition.actual,
            )
            for condition in listed
        ],
    )


class TaskOverviewService:
    """Answers the overview for one granted caller; reads only.

    Args:
        db: The request's session; only read.
        source: Where the task's dataset is read.
        catalog: The platform's output types, only for their names.
    """

    def __init__(
        self, db: AsyncSession, *, source: DatasetItemSource, catalog: OutputTypeCatalog
    ) -> None:
        self._db = db
        self._tasks = TaskSettingsRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._facts = PublicationFactsReader(db, source)
        self._progress = RunProgressReader(db)
        self._catalog = catalog

    async def get(self, grant: AccessGrant, locale: str) -> TaskOverviewData:
        """Return the granted task's rounds, counts and, for its leaders, what is next.

        Args:
            grant: The ``task.detail.view`` grant of the task-scoped request.
            locale: The request's language, for the output types' names.

        Raises:
            LookupError: A round lacks what its publication must have frozen.
            NotFoundError: The task does not exist or was archived after the grant.
            ValueError: The grant is not task-scoped.
            Exception: Whatever a read raises, unchanged.
        """
        if grant.task_id is None:
            raise ValueError("the task overview needs a task-scoped grant")
        async with read_snapshot(self._db):
            return await self._read(grant, grant.task_id, locale)

    async def _read(self, grant: AccessGrant, task_id: uuid.UUID, locale: str) -> TaskOverviewData:
        """Read and compose the overview; every read belongs to the caller's snapshot."""
        task = await self._tasks.find_settings(task_id)
        if task is None:
            raise NotFoundError
        status = as_task_status(task.status)
        cycle = await self._rounds.current_cycle(task.id)
        latest = None if cycle is None else cycle.latest_round
        latest_no = None if latest is None else latest.round_no
        next_no = _next_round_no(status, latest_no)
        leads = "project_leader" in grant.task_roles
        kinds = publication_kinds(status) if leads else ()
        rows = await self._rounds.rounds(task.id)
        options: list[TaskPublicationOptionData] = []
        if kinds:
            facts = await self._facts.read(task, cycle)
            dataset = facts.dataset
            single = await self._single_annotator(task, facts, latest, rows)
            options = [_option(kind, facts, next_no, single_annotator=single) for kind in kinds]
        else:
            dataset = await self._facts.dataset(task.id, cycle)
        progress = await self._run_progress(task.id, status, cycle) if leads else None
        total = None if dataset is None else dataset.item_count
        used = None if cycle is None else cycle.used_items
        return TaskOverviewData(
            status=status,
            current_cycle_no=None if cycle is None else cycle.cycle_no,
            current_round_no=latest_no,
            next_round_no=next_no,
            total_item_count=total,
            used_trial_item_count=used,
            official_pool_item_count=(
                None if total is None or used is None else max(total - used, 0)
            ),
            cycles=_cycles(row.cycle for row in rows),
            rounds=[self._round(row, locale) for row in rows],
            progress=progress,
            publications=options if leads else None,
        )

    async def _single_annotator(
        self,
        task: TaskSettingsRow,
        facts: PublicationFacts,
        latest: LatestRound | None,
        rows: Sequence[TrialRoundRow],
    ) -> bool:
        """Return whether really only one person annotates, so that no agreement can be computed.

        A draft is asked for the settings it has now and the people active in it, a task that
        waits for confirmation for what its latest round froze and who submitted in it. Without
        an output type that has a metric there is no agreement to miss. Who submitted is only
        looked up when all the rest holds.
        """
        if facts.status == "draft":
            return (
                facts.min_annotators == 1
                and len(facts.annotator_ids) == 1
                and any(self._catalog.iaa_metric(key) for key in task.config_payload["outputs"])
            )
        if facts.status != "waiting_iaa_confirmation" or latest is None:
            return False
        # The rows are by cycle and round, and the current cycle is the last one.
        published = rows[-1]
        return (
            published.annotators_per_item == 1
            and latest.iaa_status == "done"
            and any(target.get("metric") for target in published.targets.values())
            and await self._rounds.submitter_count(latest.run_id) == 1
        )

    async def _run_progress(
        self, task_id: uuid.UUID, status: TaskStatus, cycle: CurrentCycle | None
    ) -> TaskRunProgressData | None:
        """Return what is left of the run in progress, ``None`` when none is."""
        if status not in ("dry_run_in_progress", "official_run_in_progress"):
            return None
        run = running_run(status, cycle)
        progress = await self._progress.read(task_id, None if run is None else run.id)
        if status == "dry_run_in_progress":
            listed = trial_conditions(progress)
        else:
            latest = None if cycle is None else cycle.latest_round
            listed = official_conditions(progress, None if latest is None else latest.iaa_status)
        return _progress_data(_shown(listed, progress))

    def _round(self, row: TrialRoundRow, locale: str) -> TaskTrialRoundData:
        iaa_status = _iaa_status(row)
        computed = iaa_status in ("computed", "uncomputable")
        return TaskTrialRoundData(
            cycle_no=row.cycle.cycle_no,
            round_no=row.round_no,
            item_count=row.item_count,
            annotators_per_item=row.annotators_per_item,
            completed_at=row.completed_at,
            iaa_status=iaa_status,
            agreement=self._agreement(row, locale) if computed else None,
        )

    def _agreement(self, row: TrialRoundRow, locale: str) -> TaskRoundAgreementData:
        agreement = round_agreement(row.output_types, row.result, row.targets)
        return TaskRoundAgreementData(
            result=agreement.result,
            met_count=agreement.met_count,
            threshold_count=agreement.threshold_count,
            outputs=[
                TaskOutputAgreementData(
                    name=self._name(output.output_type, locale), **asdict(output)
                )
                for output in agreement.outputs
            ],
        )

    def _name(self, output_type: str, locale: str) -> str:
        """Return the output type's name, or its key once the platform no longer lists it."""
        known = self._catalog.is_known(output_type)
        return self._catalog.name(output_type, locale) if known else output_type


def get_task_overview_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    source: Annotated[DatasetItemSource, Depends(get_dataset_item_source)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskOverviewService:
    """FastAPI dependency: a ``TaskOverviewService`` over the request's session."""
    return TaskOverviewService(db, source=source, catalog=catalog)
