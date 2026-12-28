"""Write trial rounds the way publishing leaves them, for tests that only read them (#1146).

``add_trial_round`` publishes the next round of the task's current cycle, opening one when
there is none, and points the task at it, so several rounds share a cycle. The cycle freezes
the task's dataset version, or one of its own when the task has none.
``close_current_cycle`` is what going back to draft does (#1147): the cycle closes, the task
points at none and is a draft again. ``add_official_run`` publishes the official run after
them. Each writes one item with one slot per entry of ``holders``, by default a single slot
nobody holds, because a published run always has work; how many items a round drew is only
said on the round. Every write goes through the ORM and is committed. The
texts are made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch, DatasetItem
from app.modules.task.agreement_targets import effective_targets
from app.modules.task.models import (
    Task,
    TaskAnnotationAssignment,
    TaskConfigVersion,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.repository import PublicationRepository, RunProgressRepository
from tests.support.bound_dataset import write_dataset

__all__ = [
    "ENDED",
    "PUBLISHED",
    "SEED",
    "RoundRow",
    "add_official_run",
    "add_result",
    "add_trial_round",
    "close_current_cycle",
]

PUBLISHED = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
"""When every written round was published."""

ENDED = datetime(2026, 12, 20, 8, 0, tzinfo=UTC)
"""When every ended round ended."""

SEED = "CANARY-seed"
"""The selection seed of every written cycle; no response may carry it."""

ITEMS = 8
"""How many records the dataset of a cycle has when its task has none; each slot takes one."""

_DIGEST = "0" * 64


@dataclass(frozen=True)
class RoundRow:
    """The identifiers of one written round or official run; ``slots`` in ``holders`` order."""

    cycle_id: uuid.UUID
    round_id: uuid.UUID
    run_id: uuid.UUID
    slots: tuple[uuid.UUID, ...] = ()


async def _current_cycle(db: AsyncSession, task: Task) -> uuid.UUID:
    """Return the cycle the task points at, opening and pointing at a new one without it."""
    if task.current_run_cycle_id is not None:
        return task.current_run_cycle_id
    highest = await db.scalar(
        select(func.max(TaskRunCycle.cycle_no)).where(TaskRunCycle.task_id == task.id)
    )
    version_id = task.dataset_version_id
    if version_id is None:
        version_id = (await write_dataset(db, task.created_by_user_id, rows=ITEMS)).version_id
    cycle = TaskRunCycle(
        id=uuid.uuid4(),
        task_id=task.id,
        cycle_no=(highest or 0) + 1,
        dataset_version_id=version_id,
        config_version_id=task.current_config_version_id,
        selection_seed=SEED,
        selection_algorithm_version="v1",
        opened_at=PUBLISHED,
    )
    db.add(cycle)
    await db.flush()
    task.current_run_cycle_id = cycle.id
    await db.flush()
    return cycle.id


async def _free_items(db: AsyncSession, cycle_id: uuid.UUID) -> list[uuid.UUID]:
    """Return the items of the cycle's dataset that none of its runs holds, in source order."""
    version_id = await db.scalar(
        select(TaskRunCycle.dataset_version_id).where(TaskRunCycle.id == cycle_id)
    )
    assert version_id is not None
    used = set(
        await db.scalars(
            select(TaskRunItem.dataset_item_id).where(TaskRunItem.task_run_cycle_id == cycle_id)
        )
    )
    items = await db.scalars(
        select(DatasetItem.id)
        .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
        .where(DatasetImportBatch.dataset_version_id == version_id)
        .order_by(DatasetImportBatch.source_ordinal, DatasetItem.source_row_no)
    )
    return [item for item in items if item not in used]


async def _add_slots(
    db: AsyncSession, run: TaskRun, holders: Sequence[uuid.UUID | None]
) -> tuple[uuid.UUID, ...]:
    """Write the next free item with one slot per holder; ``None`` leaves the slot unassigned."""
    slots: list[uuid.UUID] = []
    free = await _free_items(db, run.task_run_cycle_id)
    assert len(holders) <= len(free), "the dataset has too few records left for the slots"
    for position, (holder, item_id) in enumerate(zip(holders, free, strict=False), start=1):
        db.add(
            TaskRunItem(
                task_run_id=run.id,
                dataset_item_id=item_id,
                task_run_cycle_id=run.task_run_cycle_id,
                list_position=position,
            )
        )
        await db.flush()
        slot = TaskAnnotationAssignment(
            id=uuid.uuid4(),
            task_id=run.task_id,
            task_run_id=run.id,
            dataset_item_id=item_id,
            slot_no=1,
            assignee_membership_id=holder,
            created_at=PUBLISHED,
            updated_at=PUBLISHED,
        )
        db.add(slot)
        slots.append(slot.id)
    await db.flush()
    return tuple(slots)


async def _outputs(db: AsyncSession, cycle_id: uuid.UUID) -> list[str]:
    """Return the output types the cycle froze, in the settings' order."""
    payload = await db.scalar(
        select(TaskConfigVersion.config_payload)
        .join(TaskRunCycle, TaskRunCycle.config_version_id == TaskConfigVersion.id)
        .where(TaskRunCycle.id == cycle_id)
    )
    assert payload is not None
    return list(payload["outputs"])


async def _snapshot(
    db: AsyncSession, task: Task, cycle_id: uuid.UUID, requested: int | None, per_item: int
) -> TaskSampleSnapshot:
    """Freeze the metric and the threshold in force of every output type, as publishing does."""
    targets: dict[str, Any] = {
        target.output_type: {
            "metric": None if target.metric is None else dict(target.metric.names),
            "threshold": target.threshold,
        }
        for target in effective_targets(
            OUTPUT_TYPE_CATALOG, await _outputs(db, cycle_id), task.target_agreement_overrides
        )
    }
    return TaskSampleSnapshot(
        id=uuid.uuid4(),
        task_run_cycle_id=cycle_id,
        selection_seed=SEED,
        selection_algorithm_version="v1",
        requested_sampling_value=requested,
        target_agreement_overrides=targets,
        min_annotators=per_item,
        selection_manifest_ref="manifest/example",
        selected_item_digest=_DIGEST,
        locked_at=PUBLISHED,
        locked_by_user_id=task.created_by_user_id,
    )


async def add_trial_round(
    db: AsyncSession,
    task_id: uuid.UUID,
    *,
    item_count: int = 1,
    per_item: int = 2,
    ended: bool = False,
    iaa_status: str = "pending",
    holders: Sequence[uuid.UUID | None] = (None,),
) -> RoundRow:
    """Write and commit the next round of the task's current cycle with its dry run.

    Args:
        db: The test session; committed.
        task_id: A task with its first configuration and guideline versions.
        item_count: How many items the round says it drew.
        per_item: How many annotators each item was given to.
        ended: Whether the round has ended, at ``ENDED``.
        iaa_status: The stored computation status: ``pending``, ``done`` or ``failed``.
        holders: The annotator membership of each slot; ``None`` for one nobody holds.

    Returns:
        The identifiers of the cycle, the round, the run and its slots.
    """
    await db.commit()
    task = await db.get_one(Task, task_id, populate_existing=True)
    cycle_id = await _current_cycle(db, task)
    highest = await db.scalar(
        select(func.max(TaskTrialRound.round_no)).where(
            TaskTrialRound.task_run_cycle_id == cycle_id
        )
    )
    number = (highest or 0) + 1
    trial_round = TaskTrialRound(
        id=uuid.uuid4(),
        task_id=task_id,
        task_run_cycle_id=cycle_id,
        round_no=number,
        guideline_version_id=task.current_guideline_version_id,
        sampling_value=item_count,
        prior_round_findings=None if number == 1 else "CANARY-note",
        no_change_reason=None if number == 1 else "CANARY-note",
        iaa_computation_status=iaa_status,
        created_by_user_id=task.created_by_user_id,
        created_at=PUBLISHED,
        completed_at=ENDED if ended else None,
    )
    snapshot = await _snapshot(db, task, cycle_id, item_count, per_item)
    run = TaskRun(
        id=uuid.uuid4(),
        task_id=task_id,
        task_run_cycle_id=cycle_id,
        run_type="dry_run",
        trial_round_id=trial_round.id,
        sample_snapshot_id=snapshot.id,
        guideline_version_id=task.current_guideline_version_id,
        item_count=item_count,
        publication_idempotency_key=uuid.uuid4().hex,
        publication_request_digest=_DIGEST,
        created_by_user_id=task.created_by_user_id,
        created_at=PUBLISHED,
    )
    for row in (trial_round, snapshot, run):
        db.add(row)
        await db.flush()
    slots = await _add_slots(db, run, holders)
    await db.commit()
    return RoundRow(cycle_id=cycle_id, round_id=trial_round.id, run_id=run.id, slots=slots)


async def add_official_run(
    db: AsyncSession,
    task_id: uuid.UUID,
    *,
    round_id: uuid.UUID,
    holders: Sequence[uuid.UUID | None] = (None,),
) -> RoundRow:
    """Write and commit the official run of the task's current cycle.

    Args:
        db: The test session; committed.
        task_id: A task whose current cycle has an ended round.
        round_id: That round, only returned.
        holders: The annotator membership of each slot; ``None`` for one nobody holds.

    Returns:
        The identifiers of the cycle, the round, the official run and its slots.
    """
    await db.commit()
    task = await db.get_one(Task, task_id, populate_existing=True)
    assert task.current_run_cycle_id is not None
    snapshot = await _snapshot(db, task, task.current_run_cycle_id, None, 2)
    run = TaskRun(
        id=uuid.uuid4(),
        task_id=task_id,
        task_run_cycle_id=task.current_run_cycle_id,
        run_type="official_run",
        trial_round_id=None,
        sample_snapshot_id=snapshot.id,
        guideline_version_id=task.current_guideline_version_id,
        item_count=max(len(holders), 1),
        publication_idempotency_key=uuid.uuid4().hex,
        publication_request_digest=_DIGEST,
        created_by_user_id=task.created_by_user_id,
        created_at=PUBLISHED,
    )
    for row in (snapshot, run):
        db.add(row)
        await db.flush()
    slots = await _add_slots(db, run, holders)
    await db.commit()
    return RoundRow(task.current_run_cycle_id, round_id, run.id, slots)


async def add_result(db: AsyncSession, round_id: uuid.UUID, *values: float | None) -> None:
    """Store the result of a computed round; ``None`` could not be computed.

    Args:
        db: The test session; committed.
        round_id: The round.
        values: One per output type its cycle froze, in the settings' order.
    """
    cycle_id = await db.scalar(
        select(TaskTrialRound.task_run_cycle_id).where(TaskTrialRound.id == round_id)
    )
    assert cycle_id is not None
    entries = [
        {
            "output_key": output,
            "status": "uncomputable" if value is None else "computed",
            "value": value,
            "uncomputable_reason": "stand_in" if value is None else None,
            "algorithm_version": "stand-in/1",
        }
        for output, value in zip(await _outputs(db, cycle_id), values, strict=True)
    ]
    db.add(
        TaskTrialIaaResult(
            trial_round_id=round_id,
            result_schema_version=1,
            algorithm_version="stand-in/1",
            input_digest=_DIGEST,
            result_payload={"per_output": entries},
            computed_at=ENDED,
        )
    )
    await db.commit()


async def close_current_cycle(db: AsyncSession, task_id: uuid.UUID) -> None:
    """Close the task's current cycle as going back to draft does, and commit.

    It does the two writes of ``TaskLifecycleService.close`` through the same repositories, from
    whatever status the task is in and without the audit record: that one names an account, and
    the tests that only need an earlier cycle delete theirs. ``createTaskCycleClosure`` itself is
    tested in ``test_task_cycle_closure.py``.
    """
    await db.commit()
    task = await db.get_one(Task, task_id, populate_existing=True)
    assert task.current_run_cycle_id is not None
    assert await RunProgressRepository(db).close_cycle(
        task.current_run_cycle_id, "rejected", "", ENDED
    )
    assert await PublicationRepository(db).move_status(
        task_id, before=task.status, after="draft", cycle_id=None, now=ENDED
    )
    await db.commit()
    await db.refresh(task)
