"""Write annotation work straight to the test database (submission-tables design D10).

Publishing (#768) and submitting (#779) have no entry point yet, so the hand-off and
workload tests write cycles, rounds, snapshots, runs, items, slots and records here, the
way those entry points will. A cycle publishes the task's own dataset, or an imported one
that no task is bound to when it has none. Every write goes through the ORM, is
committed, and passes every database constraint. ``slot`` and ``record`` read a slot's
assignee and a record's state back after a fresh ``rollback``, so they see what other
connections committed.

The answers are made up and hold no ground-truth answer (Hard Rule 6). The schema tests
write invalid rows with ``tests/integration/annotation_work_rows.py`` instead.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from app.modules.task.work_states import AnnotationRecordStatus
from tests.factories.datasets import stored_items
from tests.support.bound_dataset import write_dataset
from tests.support.review_units import pending_unit

__all__ = [
    "WHEN",
    "RecordState",
    "WorkRun",
    "add_record",
    "add_run",
    "add_slot",
    "made_up",
    "record",
    "slot",
]

WHEN = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
"""When the written work was published and saved; earlier than any test's own clock."""

ITEMS = 8
"""How many items an imported dataset has; a run cannot get more slots than that."""

_DIGEST = "0" * 64


@dataclass(frozen=True)
class WorkRun:
    """One published dry run and the cycle it belongs to.

    Attributes:
        task_id: The task.
        cycle_id: The publication cycle; closed when written with ``closed=True``.
        run_id: The dry run.
    """

    task_id: uuid.UUID
    cycle_id: uuid.UUID
    run_id: uuid.UUID


@dataclass(frozen=True)
class RecordState:
    """What a test asserts about one stored record.

    Attributes:
        author_membership_id: Who wrote it.
        status: ``saved``, ``submitted`` or ``abandoned``.
        answer_payload: The stored answer.
        submitted_at: When it was submitted, if it was.
        abandoned_at: When it was abandoned, if it was.
    """

    author_membership_id: uuid.UUID
    status: str
    answer_payload: dict[str, Any]
    submitted_at: datetime | None
    abandoned_at: datetime | None


def made_up(answer: str) -> dict[str, Any]:
    """Return a stored answer of one label, for a test that only tells answers apart."""
    return {
        "outputs": [
            {
                "kind": "single_label",
                "value": {"paths": [[answer]]},
                "bypassed": False,
                "bypass_reason": "",
            }
        ]
    }


async def add_run(db: AsyncSession, task_id: uuid.UUID, *, closed: bool = False) -> WorkRun:
    """Write and commit a new cycle with one round, one snapshot and one dry run.

    Args:
        db: The test session; committed.
        task_id: A task with its first configuration and guideline versions.
        closed: Write the cycle as closed (``rejected``); a task holds one open cycle.

    Returns:
        The ids of the cycle and the run.
    """
    task = await db.get_one(Task, task_id)
    cycle_no = (
        await db.scalar(
            select(func.coalesce(func.max(TaskRunCycle.cycle_no), 0)).where(
                TaskRunCycle.task_id == task_id
            )
        )
        or 0
    ) + 1
    version_id = task.dataset_version_id
    if version_id is None:
        version_id = (await write_dataset(db, task.created_by_user_id, rows=ITEMS)).version_id
    cycle = TaskRunCycle(
        id=uuid.uuid4(),
        task_id=task_id,
        cycle_no=cycle_no,
        dataset_version_id=version_id,
        config_version_id=task.current_config_version_id,
        selection_seed="seed",
        selection_algorithm_version="v1",
        opened_at=WHEN,
        closed_at=WHEN if closed else None,
        close_reason="rejected" if closed else None,
    )
    trial_round = TaskTrialRound(
        id=uuid.uuid4(),
        task_id=task_id,
        task_run_cycle_id=cycle.id,
        round_no=1,
        guideline_version_id=task.current_guideline_version_id,
        sampling_value=1,
        created_by_user_id=task.created_by_user_id,
        created_at=WHEN,
    )
    snapshot = TaskSampleSnapshot(
        id=uuid.uuid4(),
        task_run_cycle_id=cycle.id,
        selection_seed="seed",
        selection_algorithm_version="v1",
        requested_sampling_value=1,
        target_agreement_overrides={},
        min_annotators=2,
        selection_manifest_ref="manifest/example",
        selected_item_digest=_DIGEST,
        locked_at=WHEN,
        locked_by_user_id=task.created_by_user_id,
    )
    run = TaskRun(
        id=uuid.uuid4(),
        task_id=task_id,
        task_run_cycle_id=cycle.id,
        run_type="dry_run",
        trial_round_id=trial_round.id,
        sample_snapshot_id=snapshot.id,
        guideline_version_id=task.current_guideline_version_id,
        item_count=1,
        publication_idempotency_key=uuid.uuid4().hex,
        publication_request_digest=_DIGEST,
        created_by_user_id=task.created_by_user_id,
        created_at=WHEN,
    )
    for row in (cycle, trial_round, snapshot, run):
        db.add(row)
        await db.flush()
    await db.commit()
    return WorkRun(task_id=task_id, cycle_id=cycle.id, run_id=run.id)


async def _version_of(db: AsyncSession, cycle_id: uuid.UUID) -> uuid.UUID:
    return (await db.get_one(TaskRunCycle, cycle_id)).dataset_version_id


async def add_slot(db: AsyncSession, run: WorkRun, assignee: uuid.UUID | None) -> uuid.UUID:
    """Write and commit the next item of ``run``'s dataset with one slot assigned to ``assignee``.

    Args:
        db: The test session; committed.
        run: The run the item joins.
        assignee: The annotator membership the slot is assigned to; ``None`` leaves it
            unassigned.

    Returns:
        The slot's id.
    """
    listed = (
        await db.scalar(
            select(func.count())
            .select_from(TaskRunItem)
            .where(TaskRunItem.task_run_id == run.run_id)
        )
        or 0
    )
    items = await stored_items(db, await _version_of(db, run.cycle_id))
    item_id = items[listed].item_id
    db.add(
        TaskRunItem(
            task_run_id=run.run_id,
            dataset_item_id=item_id,
            task_run_cycle_id=run.cycle_id,
            list_position=listed + 1,
        )
    )
    await db.flush()
    assignment = TaskAnnotationAssignment(
        id=uuid.uuid4(),
        task_id=run.task_id,
        task_run_id=run.run_id,
        dataset_item_id=item_id,
        slot_no=1,
        assignee_membership_id=assignee,
        created_at=WHEN,
        updated_at=WHEN,
    )
    db.add(assignment)
    await db.commit()
    return assignment.id


async def add_record(
    db: AsyncSession,
    run: WorkRun,
    assignment_id: uuid.UUID,
    author: uuid.UUID,
    status: AnnotationRecordStatus = "saved",
    *,
    answer: str = "draft",
    at: datetime = WHEN,
) -> uuid.UUID:
    """Write and commit one record of a slot, and the review unit of a submitted one.

    Args:
        db: The test session; committed.
        run: The slot's run.
        assignment_id: The slot.
        author: The annotator membership that wrote it.
        status: ``saved``, ``submitted`` or ``abandoned``; the matching time is ``at``.
        answer: A made-up answer, so a test can tell two records apart.
        at: When it was saved, and submitted or abandoned.

    Returns:
        The record's id.
    """
    row = AnnotationRecord(
        id=uuid.uuid4(),
        task_id=run.task_id,
        run_id=run.run_id,
        assignment_id=assignment_id,
        author_membership_id=author,
        answer_payload=made_up(answer),
        version=1,
        status=status,
        saved_at=at,
        submitted_at=at if status == "submitted" else None,
        abandoned_at=at if status == "abandoned" else None,
    )
    db.add(row)
    if status == "submitted":
        db.add(pending_unit(await db.get_one(TaskAnnotationAssignment, assignment_id)))
    await db.commit()
    return row.id


async def slot(db: AsyncSession, assignment_id: uuid.UUID) -> uuid.UUID | None:
    """Return the slot's assignee as committed now; ``None`` when it is unassigned."""
    await db.rollback()
    return await db.scalar(
        select(TaskAnnotationAssignment.assignee_membership_id).where(
            TaskAnnotationAssignment.id == assignment_id
        )
    )


async def record(db: AsyncSession, record_id: uuid.UUID) -> RecordState:
    """Return the record's state as committed now."""
    await db.rollback()
    row = (
        await db.execute(
            select(
                AnnotationRecord.author_membership_id,
                AnnotationRecord.status,
                AnnotationRecord.answer_payload,
                AnnotationRecord.submitted_at,
                AnnotationRecord.abandoned_at,
            ).where(AnnotationRecord.id == record_id)
        )
    ).one()
    return RecordState(
        author_membership_id=row.author_membership_id,
        status=row.status,
        answer_payload=row.answer_payload,
        submitted_at=row.submitted_at,
        abandoned_at=row.abandoned_at,
    )
