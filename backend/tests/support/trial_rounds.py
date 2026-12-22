"""Write trial rounds the way publishing leaves them, for tests that only read them (#1146).

``add_trial_round`` publishes the next round of the task's current cycle, opening one when
there is none, and points the task at it, so several rounds share a cycle. The cycle freezes
the task's dataset version, or one of its own when the task has none.
``close_current_cycle`` is what going back to draft does (#1147): the cycle closes, the task
points at none and is a draft again. Items and slots are not written: what reads a round
takes its count from the round. Every write goes through the ORM and is committed. The
texts are made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    Task,
    TaskRun,
    TaskRunCycle,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from tests.support.bound_dataset import write_dataset

__all__ = [
    "ENDED",
    "PUBLISHED",
    "SEED",
    "RoundRow",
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

_DIGEST = "0" * 64


@dataclass(frozen=True)
class RoundRow:
    """The identifiers of one written round."""

    cycle_id: uuid.UUID
    round_id: uuid.UUID
    run_id: uuid.UUID


async def _current_cycle(db: AsyncSession, task: Task) -> uuid.UUID:
    """Return the cycle the task points at, opening and pointing at a new one without it."""
    if task.current_run_cycle_id is not None:
        return task.current_run_cycle_id
    highest = await db.scalar(
        select(func.max(TaskRunCycle.cycle_no)).where(TaskRunCycle.task_id == task.id)
    )
    version_id = task.dataset_version_id
    if version_id is None:
        version_id = (await write_dataset(db, task.created_by_user_id, rows=2)).version_id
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


async def add_trial_round(
    db: AsyncSession,
    task_id: uuid.UUID,
    *,
    item_count: int = 1,
    per_item: int = 2,
    ended: bool = False,
    iaa_status: str = "pending",
) -> RoundRow:
    """Write and commit the next round of the task's current cycle with its dry run.

    Args:
        db: The test session; committed.
        task_id: A task with its first configuration and guideline versions.
        item_count: How many items the round says it drew.
        per_item: How many annotators each item was given to.
        ended: Whether the round has ended, at ``ENDED``.
        iaa_status: The stored computation status: ``pending``, ``done`` or ``failed``.

    Returns:
        The identifiers of the cycle, the round and the run.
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
    snapshot = TaskSampleSnapshot(
        id=uuid.uuid4(),
        task_run_cycle_id=cycle_id,
        selection_seed=SEED,
        selection_algorithm_version="v1",
        requested_sampling_value=item_count,
        target_agreement_overrides={},
        min_annotators=per_item,
        selection_manifest_ref="manifest/example",
        selected_item_digest=_DIGEST,
        locked_at=PUBLISHED,
        locked_by_user_id=task.created_by_user_id,
    )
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
    await db.commit()
    return RoundRow(cycle_id=cycle_id, round_id=trial_round.id, run_id=run.id)


async def add_result(db: AsyncSession, round_id: uuid.UUID, *values: float | None) -> None:
    """Store the result of a computed round, one output per value; ``None`` has no value."""
    entries = [
        {
            "output_key": f"output-{position}",
            "status": "uncomputable" if value is None else "computed",
            "value": value,
            "uncomputable_reason": "stand_in" if value is None else None,
            "algorithm_version": "stand-in/1",
        }
        for position, value in enumerate(values)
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
    """Close the task's current cycle as going back to draft does, and commit."""
    await db.commit()
    task = await db.get_one(Task, task_id, populate_existing=True)
    await db.execute(
        update(TaskRunCycle)
        .where(TaskRunCycle.id == task.current_run_cycle_id)
        .values(closed_at=ENDED, close_reason="rejected")
    )
    task.current_run_cycle_id = None
    task.status = "draft"
    await db.commit()
