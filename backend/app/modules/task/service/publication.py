"""Publishing a dry-run round or the official run (system-design §發布的交易).

``TaskPublicationService.publish`` owns one transaction per request: everything is published
or nothing is. Its first write locks the task with the lock member changes use, so two
publications, a member change and a publication, or a settings save and a publication run one
after the other and the later one reads what the earlier one left. Under the lock it looks
for a retry before it looks at the status, because a publication that succeeded has moved
the status itself. The conditions, the draw and the assignments are all done before the first
row is added; a refusal and a replay end in a rollback, so they leave no trace, not even the
task's ``updated_at``. The transaction makes no network call and writes no file.

What the annotation list is searched by has to be there before a run is. Making it takes far
longer than anybody may wait for the lock, so the transaction only counts it, right before its
first row. When some of it is missing the request lets go of the lock, prepares it in small
transactions of its own (``SearchTextWriter``) and starts again from the lock: whatever was
saved meanwhile counts. A replay and a refusal are answered before that and prepare nothing.
What is prepared for a publication that fails afterwards stays for the next one; no run points
at it, so nobody can find anything by it.

No answer, split or item content passes through here: the dataset item source cannot give
one (Hard Rule 6). A refusal because test records have no answer says how many and, to a
leader who does not annotate the task, which; they are read only then. The revision notes
are stored on the round and go nowhere else.
"""

import asyncio
import uuid
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor
from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, is_write_conflict
from app.core.errors import NotFoundError
from app.modules.task.agreement_targets import effective_targets
from app.modules.task.dataset_items import DatasetBinding, DatasetItemSource
from app.modules.task.errors import (
    TaskPublicationConflictError,
    TaskPublicationInvalidError,
    TaskPublicationStateChangedError,
)
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.publication_checks import (
    PublicationFacts,
    condition_problems,
    conditions,
    note_problems,
    publication_kinds,
    request_digest,
)
from app.modules.task.repository import (
    CurrentCycle,
    CycleValues,
    PublicationRepository,
    PublishedRun,
    RoundValues,
    RunValues,
    TaskMemberWriteRepository,
    TaskSettingsRepository,
    TaskSettingsRow,
    TrialRoundRepository,
)
from app.modules.task.run_selection import (
    SELECTION_ALGORITHM_VERSION,
    SelectionShortageError,
    Slot,
    assign_trial,
    digest,
    draw,
    new_seed,
    rotate_official,
)
from app.modules.task.schemas import TaskPublicationCreate, TaskPublicationData
from app.modules.task.service.dataset_sources import answer_gap_problems, get_dataset_item_source
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.problems import problem_details
from app.modules.task.service.publication_events import RunPublished, after_run_published
from app.modules.task.service.publication_facts import PublicationFactsReader
from app.modules.task.service.refusal import explain_refusal
from app.modules.task.service.search_texts import SearchTextsMissing, SearchTextWriter
from app.modules.task.service.status_changes import StatusChange, StatusChangeWriter
from app.modules.task.statuses import TASK_STATUSES, as_task_status
from app.modules.task.task_create_rules import CreateProblem

__all__ = ["PublicationOutcome", "TaskPublicationService", "get_task_publication_service"]


@dataclass(frozen=True)
class PublicationOutcome:
    """The result of one publication request.

    Attributes:
        data: What was published, now or by the first send of the same request.
        replayed: Whether an earlier send had already published it; nothing was written.
    """

    data: TaskPublicationData
    replayed: bool


@dataclass(frozen=True)
class _Selection:
    """The items of a run in list order, who gets them, and the seed that drew them."""

    items: tuple[uuid.UUID, ...]
    slots: list[Slot]
    seed: str


def _select(
    facts: PublicationFacts,
    item_ids: Collection[uuid.UUID],
    used: Collection[uuid.UUID],
    seed: str,
    *,
    official: bool,
) -> _Selection:
    """Draw and assign one run from plain values; safe to run in a thread.

    Raises:
        SelectionShortageError: The draw is not exactly what the conditions promised, for
            example because the source's items do not match its count.
    """
    if official:
        items = draw(item_ids, used, seed, None)
        if len(items) != facts.pool:
            raise SelectionShortageError("the items left do not match the dataset's count")
        return _Selection(items, rotate_official(items, facts.annotator_ids), seed)
    items = draw(item_ids, used, seed, facts.sampling_value)
    slots = assign_trial(items, facts.annotator_ids, facts.min_annotators)
    return _Selection(items, slots, seed)


def _replayed(run: PublishedRun) -> PublicationOutcome:
    official = run.kind == "official_run"
    data = TaskPublicationData(
        kind="official_run" if official else "dry_run",
        cycle_no=run.cycle_no,
        round_no=run.round_no,
        item_count=run.item_count,
        annotators_per_item=1 if official else run.min_annotators,
        published_at=run.published_at,
    )
    return PublicationOutcome(data=data, replayed=True)


class TaskPublicationService:
    """Publishes for one granted project leader and owns the transaction.

    Args:
        db: The request's session; written and committed.
        source: Where the task's dataset is read.
        catalog: The registered metrics and default thresholds a run freezes.
        clock: The time of a publication; read once.
        seeds: Makes the seed of a new cycle.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        source: DatasetItemSource,
        catalog: OutputTypeCatalog,
        clock: Clock = utc_now,
        seeds: Callable[[], str] = new_seed,
    ) -> None:
        self._db = db
        self._source = source
        self._catalog = catalog
        self._clock = clock
        self._seeds = seeds
        self._locks = TaskMemberWriteRepository(db)
        self._tasks = TaskSettingsRepository(db)
        self._rounds = TrialRoundRepository(db)
        self._facts = PublicationFactsReader(db, source)
        self._runs = PublicationRepository(db)
        self._statuses = StatusChangeWriter(db)
        self._texts = SearchTextWriter(db, source)

    async def publish(
        self, grant: AccessGrant, key: uuid.UUID, request: TaskPublicationCreate
    ) -> PublicationOutcome:
        """Publish ``request`` once under ``key``.

        Args:
            grant: The project leader's grant of the task-scoped request.
            key: The retry key; it recognises a repeat for as long as the task exists.
            request: What to publish, as sent.

        Returns:
            What was published. A repeat of a request that already published returns what it
            published then, whatever happened to the task since.

        Raises:
            NotFoundError: The task is gone or archived, or the caller lost every role.
            PermissionDeniedError: The caller no longer leads the task.
            TaskPublicationConflictError: ``key`` already published other content.
            TaskPublicationStateChangedError: The status does not allow ``request.kind``, the
                current cycle is not ``request.cycle_no``, its latest round is not
                ``request.latest_round_no``, the settings changed again and again while the
                publication was being prepared, or the database gave up on a concurrent write.
            TaskPublicationInvalidError: The notes or conditions are not met; ``errors`` lists
                every one.
            Exception: Anything else, after a rollback, unchanged: a server fault. When the
                commit itself failed the outcome is unknown, and the same key settles it.
        """
        try:
            outcome, event = await self._texts.until_prepared(
                lambda: self._publish(grant, key, request)
            )
        except BaseException as exc:
            await self._db.rollback()
            if isinstance(exc, SearchTextsMissing) or is_write_conflict(exc):
                raise TaskPublicationStateChangedError from None
            raise
        if event is not None:
            after_run_published(event)
        return outcome

    async def _publish(
        self, grant: AccessGrant, key: uuid.UUID, request: TaskPublicationCreate
    ) -> tuple[PublicationOutcome, RunPublished | None]:
        task_id, now = await self._lock(grant)
        wanted = request_digest(request)
        earlier = await self._runs.find_by_key(task_id, key)
        if earlier is not None:
            if earlier.request_digest != wanted:
                raise TaskPublicationConflictError
            await self._db.rollback()
            return _replayed(earlier), None

        task = await self._tasks.find_settings(task_id)
        if task is None:
            raise NotFoundError
        cycle = await self._rounds.current_cycle(task_id)
        round_no = self._round_no(task, cycle, request)
        facts = await self._facts.read(task, cycle)
        problems = note_problems(round_no, request.revision_notes)
        problems += condition_problems(conditions(request.kind, facts))
        problems += await self._answer_gaps(task_id, grant.principal.user_id, facts.dataset)
        if problems:
            raise TaskPublicationInvalidError(errors=problem_details(problems))
        if facts.dataset is None:
            raise LookupError("the conditions passed without a dataset")

        selection = await self._draw(task, cycle, facts, facts.dataset, round_no is None)
        cycle_id, cycle_no = (
            (cycle.id, cycle.cycle_no)
            if cycle is not None
            else await self._open_cycle(task, facts.dataset, selection.seed, now)
        )
        run_id = await self._runs.add_run(
            RunValues(
                task_id=task_id,
                cycle_id=cycle_id,
                guideline_version_id=task.guideline.id,
                round=self._round_values(round_no, request),
                item_count=len(selection.items),
                min_annotators=facts.min_annotators,
                targets=self._targets(task),
                seed=selection.seed,
                algorithm_version=SELECTION_ALGORITHM_VERSION,
                items_digest=digest(selection.items),
                key=key,
                request_digest=wanted,
                user_id=grant.principal.user_id,
                now=now,
            )
        )
        await self._runs.add_items(run_id, cycle_id, selection.items)
        await self._runs.add_slots(task_id, run_id, selection.slots, now)
        await self._statuses.move(
            task_id,
            StatusChange(
                before=facts.status,
                after=("official_run_in_progress" if round_no is None else "dry_run_in_progress"),
                reason_code=f"{request.kind}_published",
                cycle_id=cycle_id,
            ),
            AuditActor.user(grant.principal.user_id, grant.principal.role),
            now,
        )
        await self._db.commit()

        data = TaskPublicationData(
            kind=request.kind,
            cycle_no=cycle_no,
            round_no=round_no,
            item_count=len(selection.items),
            annotators_per_item=1 if round_no is None else facts.min_annotators,
            published_at=now,
        )
        assigned = {slot.member_id for slot in selection.slots}
        event = RunPublished(
            task_id=task_id,
            run_id=run_id,
            kind=request.kind,
            round_no=round_no,
            item_count=len(selection.items),
            assignee_ids=tuple(m for m in facts.annotator_ids if m in assigned),
        )
        return PublicationOutcome(data=data, replayed=False), event

    async def _answer_gaps(
        self, task_id: uuid.UUID, user_id: uuid.UUID, dataset: DatasetBinding | None
    ) -> list[CreateProblem]:
        """Return the missing answers when they block the dataset; nothing is read otherwise.

        Whether the caller annotates is decided with the roles held at the lock, which every
        member change takes, and not with those of the grant. Only somebody who then leads the
        task and does not annotate it is told which records they are.
        """
        if dataset is None or dataset.block_reason != "incomplete_records":
            return []
        roles = await TaskRoleReader().active_roles(self._db, task_id, user_id)
        told = "project_leader" in roles and "annotator" not in roles
        return await answer_gap_problems(self._db, dataset.version_id, with_positions=told)

    async def _lock(self, grant: AccessGrant) -> tuple[uuid.UUID, datetime]:
        """Lock the granted task for its project leader; return it with the time used."""
        if grant.task_id is None:
            raise ValueError("publishing needs a task-scoped grant")
        now = self._clock()
        if not await self._locks.lock_task(grant.task_id, grant.principal.user_id, now):
            await explain_refusal(
                self._db,
                TaskRoleReader(),
                grant.principal,
                grant.task_id,
                allowed=TASK_STATUSES,
                refusal=TaskPublicationStateChangedError,
                stale=TaskPublicationStateChangedError,
            )
        return grant.task_id, now

    @staticmethod
    def _round_no(
        task: TaskSettingsRow, cycle: CurrentCycle | None, request: TaskPublicationCreate
    ) -> int | None:
        """Return the round to publish, ``None`` for the official run.

        Raises:
            TaskPublicationStateChangedError: The task is not where the caller saw it.
        """
        cycle_no = None if cycle is None else cycle.cycle_no
        latest = None if cycle is None or cycle.latest_round is None else cycle.latest_round
        latest_no = None if latest is None else latest.round_no
        allowed = request.kind in publication_kinds(as_task_status(task.status))
        seen = (request.cycle_no, request.latest_round_no)
        if not allowed or seen != (cycle_no, latest_no):
            raise TaskPublicationStateChangedError
        return None if request.kind == "official_run" else (latest_no or 0) + 1

    async def _draw(
        self,
        task: TaskSettingsRow,
        cycle: CurrentCycle | None,
        facts: PublicationFacts,
        dataset: DatasetBinding,
        official: bool,
    ) -> _Selection:
        """Read the items and draw and assign the run; nothing is written yet.

        Raises:
            SelectionShortageError: The source's items do not match what it announced; a
                server fault. Nothing smaller is published and no duplicate is dropped.
            SearchTextsMissing: They have to be prepared first.
        """
        item_ids = await self._source.item_ids(self._db, task.id, dataset.version_id)
        self._check_items(item_ids, dataset)
        if cycle is None:
            used, seed = frozenset[uuid.UUID](), self._seeds()
        else:
            used = await self._runs.used_item_ids(cycle.id)
            seed = await self._runs.seed_of(cycle.id)
        # Up to seconds of pure computing for a large round: a thread keeps the event loop
        # free. Only plain values go in; the session never leaves this task.
        selection = await asyncio.to_thread(_select, facts, item_ids, used, seed, official=official)
        await self._texts.require(task, dataset)
        return selection

    @staticmethod
    def _check_items(item_ids: Sequence[uuid.UUID], dataset: DatasetBinding) -> None:
        distinct = {item for item in item_ids if isinstance(item, uuid.UUID)}
        if not len(distinct) == len(item_ids) == dataset.item_count:
            raise SelectionShortageError("the dataset's items do not match its count")

    async def _open_cycle(
        self, task: TaskSettingsRow, dataset: DatasetBinding, seed: str, now: datetime
    ) -> tuple[uuid.UUID, int]:
        return await self._runs.open_cycle(
            CycleValues(
                task_id=task.id,
                dataset_version_id=dataset.version_id,
                config_version_id=task.config_version_id,
                seed=seed,
                algorithm_version=SELECTION_ALGORITHM_VERSION,
                opened_at=now,
            )
        )

    @staticmethod
    def _round_values(round_no: int | None, request: TaskPublicationCreate) -> RoundValues | None:
        if round_no is None:
            return None
        notes = request.revision_notes
        return RoundValues(
            round_no=round_no,
            prior_round_findings=None if notes is None else notes.prior_round_findings,
            guideline_change_summary=None if notes is None else notes.guideline_change_summary,
            no_change_reason=None if notes is None else notes.no_change_reason,
        )

    def _targets(self, task: TaskSettingsRow) -> dict[str, Any]:
        """Return each output type's metric names and threshold in force, ``None`` for none."""
        targets = effective_targets(
            self._catalog, task.config_payload["outputs"], task.agreement_overrides
        )
        return {
            target.output_type: {
                "metric": None if target.metric is None else dict(target.metric.names),
                "threshold": target.threshold,
            }
            for target in targets
        }


def get_task_publication_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    source: Annotated[DatasetItemSource, Depends(get_dataset_item_source)],
    catalog: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
) -> TaskPublicationService:
    """FastAPI dependency: a ``TaskPublicationService`` over the request's session."""
    return TaskPublicationService(db, source=source, catalog=catalog)
