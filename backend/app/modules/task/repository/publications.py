"""Writes of a publication and the reads only it needs (repository layer; B1, B4, B5).

A publication is written once and never changed: a cycle, a selection snapshot, a trial
round for a dry run, the run, its items in list order and one slot per assignment. The
items and slots go in batches, so the number of statements follows the number of rows and
never the size of the team. ``find_by_key`` looks a retry up by task, because the unique keys
only recognise one within the same round. Nothing here commits: the service that owns the
transaction locks the task first.
"""

import typing
import uuid
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import CursorResult, Table, func, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    Task,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from app.modules.task.run_selection import Slot

__all__ = [
    "INSERT_BATCH_SIZE",
    "CycleValues",
    "PublicationRepository",
    "PublishedRun",
    "RoundValues",
    "RunValues",
]

INSERT_BATCH_SIZE = 5_000
"""How many items or slots one ``INSERT`` statement is sent with."""


@dataclass(frozen=True)
class PublishedRun:
    """A run as its publication answered it, for a retry.

    Attributes:
        request_digest: The digest of the request that published it.
        kind: The stage it publishes.
        cycle_no: The number of its cycle.
        round_no: Its round, or ``None`` for the official run.
        item_count: How many items it holds.
        min_annotators: The annotators per dry-run item, as its snapshot froze them.
        published_at: When it was published.
    """

    request_digest: str
    kind: str
    cycle_no: int
    round_no: int | None
    item_count: int
    min_annotators: int
    published_at: datetime


@dataclass(frozen=True)
class CycleValues:
    """A new publication cycle and what it freezes."""

    task_id: uuid.UUID
    dataset_version_id: uuid.UUID
    config_version_id: uuid.UUID
    seed: str
    algorithm_version: str
    opened_at: datetime


@dataclass(frozen=True)
class RoundValues:
    """What only a dry run has: its round number and revision notes."""

    round_no: int
    prior_round_findings: str | None
    guideline_change_summary: str | None
    no_change_reason: str | None


@dataclass(frozen=True)
class RunValues:
    """A run with its selection snapshot and, for a dry run, its round.

    Attributes:
        task_id: The task.
        cycle_id: The cycle it belongs to.
        guideline_version_id: The guideline version it is pinned to.
        round: The trial round; ``None`` for the official run.
        item_count: How many items it holds.
        min_annotators: The annotators per dry-run item now in force.
        targets: Each output type's metric names and threshold in force.
        seed: The seed the items were drawn with.
        algorithm_version: The selection algorithm.
        items_digest: The digest of the ordered item identifiers.
        key: The publication's retry key.
        request_digest: The digest of the request.
        user_id: Who published it.
        now: When.
    """

    task_id: uuid.UUID
    cycle_id: uuid.UUID
    guideline_version_id: uuid.UUID
    round: RoundValues | None
    item_count: int
    min_annotators: int
    targets: Mapping[str, Any]
    seed: str
    algorithm_version: str
    items_digest: str
    key: uuid.UUID
    request_digest: str
    user_id: uuid.UUID
    now: datetime


def _batches[T](rows: Sequence[T]) -> Iterator[Sequence[T]]:
    for start in range(0, len(rows), INSERT_BATCH_SIZE):
        yield rows[start : start + INSERT_BATCH_SIZE]


class PublicationRepository:
    """Writes cycles, rounds, runs, items and slots; never commits.

    Every method passes a ``sqlalchemy.exc.SQLAlchemyError`` on unchanged.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def find_by_key(self, task_id: uuid.UUID, key: uuid.UUID) -> PublishedRun | None:
        """Return the task's run published under ``key``, in any round or cycle, or ``None``."""
        row = (
            await self._session.execute(
                select(
                    TaskRun.publication_request_digest,
                    TaskRun.run_type,
                    TaskRunCycle.cycle_no,
                    TaskTrialRound.round_no,
                    TaskRun.item_count,
                    TaskSampleSnapshot.min_annotators,
                    TaskRun.created_at,
                )
                .join(TaskRunCycle, TaskRunCycle.id == TaskRun.task_run_cycle_id)
                .join(TaskSampleSnapshot, TaskSampleSnapshot.id == TaskRun.sample_snapshot_id)
                .outerjoin(TaskTrialRound, TaskTrialRound.id == TaskRun.trial_round_id)
                .where(TaskRun.task_id == task_id, TaskRun.publication_idempotency_key == str(key))
            )
        ).one_or_none()
        if row is None:
            return None
        return PublishedRun(
            request_digest=row.publication_request_digest,
            kind=row.run_type,
            cycle_no=row.cycle_no,
            round_no=row.round_no,
            item_count=row.item_count,
            min_annotators=row.min_annotators,
            published_at=row.created_at,
        )

    async def seed_of(self, cycle_id: uuid.UUID) -> str:
        """Return the cycle's selection seed; it never goes into a response or a log."""
        result = await self._session.scalars(
            select(TaskRunCycle.selection_seed).where(TaskRunCycle.id == cycle_id)
        )
        return result.one()

    async def used_item_ids(self, cycle_id: uuid.UUID) -> frozenset[uuid.UUID]:
        """Return every item the cycle's runs hold."""
        result = await self._session.scalars(
            select(TaskRunItem.dataset_item_id).where(TaskRunItem.task_run_cycle_id == cycle_id)
        )
        return frozenset(result)

    async def open_cycle(self, values: CycleValues) -> tuple[uuid.UUID, int]:
        """Add the task's next cycle; return its identifier and number."""
        highest = await self._session.scalar(
            select(func.max(TaskRunCycle.cycle_no)).where(TaskRunCycle.task_id == values.task_id)
        )
        cycle_id, cycle_no = uuid.uuid4(), (highest or 0) + 1
        await self._insert(
            TaskRunCycle,
            {
                "id": cycle_id,
                "task_id": values.task_id,
                "cycle_no": cycle_no,
                "dataset_version_id": values.dataset_version_id,
                "config_version_id": values.config_version_id,
                "selection_seed": values.seed,
                "selection_algorithm_version": values.algorithm_version,
                "opened_at": values.opened_at,
            },
        )
        return cycle_id, cycle_no

    async def add_run(self, values: RunValues) -> uuid.UUID:
        """Add the selection snapshot, the round of a dry run and the run; return the run."""
        run_id, snapshot_id = uuid.uuid4(), uuid.uuid4()
        round_id = None if values.round is None else uuid.uuid4()
        published = {"created_by_user_id": values.user_id, "created_at": values.now}
        scope = {"task_id": values.task_id, "task_run_cycle_id": values.cycle_id}
        await self._insert(
            TaskSampleSnapshot,
            {
                "id": snapshot_id,
                "task_run_cycle_id": values.cycle_id,
                "selection_seed": values.seed,
                "selection_algorithm_version": values.algorithm_version,
                "requested_sampling_value": None if values.round is None else values.item_count,
                "target_agreement_overrides": dict(values.targets),
                "min_annotators": values.min_annotators,
                "selection_manifest_ref": f"run-items:sha256:{values.items_digest}",
                "selected_item_digest": values.items_digest,
                "locked_at": values.now,
                "locked_by_user_id": values.user_id,
            },
        )
        if values.round is not None:
            await self._insert(
                TaskTrialRound,
                {
                    "id": round_id,
                    **scope,
                    "round_no": values.round.round_no,
                    "guideline_version_id": values.guideline_version_id,
                    "sampling_value": values.item_count,
                    "prior_round_findings": values.round.prior_round_findings,
                    "guideline_change_summary": values.round.guideline_change_summary,
                    "no_change_reason": values.round.no_change_reason,
                    **published,
                },
            )
        await self._insert(
            TaskRun,
            {
                "id": run_id,
                **scope,
                "run_type": "official_run" if values.round is None else "dry_run",
                "trial_round_id": round_id,
                "sample_snapshot_id": snapshot_id,
                "guideline_version_id": values.guideline_version_id,
                "item_count": values.item_count,
                "publication_idempotency_key": str(values.key),
                "publication_request_digest": values.request_digest,
                **published,
            },
        )
        return run_id

    async def add_items(
        self, run_id: uuid.UUID, cycle_id: uuid.UUID, items: Sequence[uuid.UUID]
    ) -> None:
        """Add the run's items; their place in ``items`` is their list position, from 1."""
        numbered = list(enumerate(items, start=1))
        for batch in _batches(numbered):
            await self._insert(
                TaskRunItem,
                [
                    {
                        "task_run_id": run_id,
                        "dataset_item_id": item,
                        "task_run_cycle_id": cycle_id,
                        "list_position": position,
                    }
                    for position, item in batch
                ],
            )

    async def add_slots(
        self, task_id: uuid.UUID, run_id: uuid.UUID, slots: Sequence[Slot], now: datetime
    ) -> None:
        """Add one annotation slot per assignment."""
        for batch in _batches(slots):
            await self._insert(
                TaskAnnotationAssignment,
                [
                    {
                        "id": uuid.uuid4(),
                        "task_id": task_id,
                        "task_run_id": run_id,
                        "dataset_item_id": slot.item_id,
                        "slot_no": slot.slot_no,
                        "assignee_membership_id": slot.member_id,
                        "created_at": now,
                        "updated_at": now,
                    }
                    for slot in batch
                ],
            )

    async def move_status(
        self,
        task_id: uuid.UUID,
        *,
        before: str,
        after: str,
        cycle_id: uuid.UUID | None,
        now: datetime,
    ) -> bool:
        """Move the task from ``before`` to ``after`` and point it at ``cycle_id``.

        Returns:
            Whether the row was changed: ``False`` when the task is not in ``before``.
        """
        result = await self._session.execute(
            update(Task)
            .where(Task.id == task_id, Task.status == before)
            .values(status=after, current_run_cycle_id=cycle_id, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        return int(typing.cast("CursorResult[Any]", result).rowcount) == 1

    async def _insert(
        self, model: type[Any], rows: Mapping[str, Any] | list[dict[str, Any]]
    ) -> None:
        """Insert through the table, not the unit of work: one statement, one parameter set each.

        The deferred foreign key from the task to its cycle and the cycle's own to the task
        would otherwise leave the order of the inserts to the ORM.
        """
        table: Table = model.__table__
        await self._session.execute(insert(table), rows)
