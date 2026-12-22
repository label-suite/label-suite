"""Raw rows of the nine annotation work tables, for the schema and migration tests.

The rows are written with Core ``insert`` so nothing in the application stands between the
write and the constraint under test. ``write_chain`` writes one account, one task with its
first configuration and guideline versions and one annotator membership, then one row of
each annotation work table on top of them. Each ``*_row`` function returns a complete,
valid row that a test overrides key by key to make it invalid.

These rows only exercise the schema; the service-level helper that the handover tests use
is ``tests/support/annotation_work.py``. The file has no ``test_`` prefix, so pytest does
not collect it.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, async_sessionmaker

from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    Submission,
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task

WHEN = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
DIGEST = "0" * 64

ANNOTATION_WORK_MODELS = (
    AnnotationHistoryEvent,
    AnnotationRecord,
    Submission,
    TaskAnnotationAssignment,
    TaskRunItem,
    TaskRun,
    TaskSampleSnapshot,
    TaskTrialRound,
    TaskRunCycle,
)
"""The nine annotation work models, children first, so deleting in this order succeeds."""

ANNOTATION_WORK_TABLES = frozenset(model.__tablename__ for model in ANNOTATION_WORK_MODELS)

LATER_WORK_TABLES = frozenset({"task_trial_iaa_result", "task_annotation_exclusion"})
"""The tables later revisions added next to the nine."""


@dataclass(frozen=True)
class TaskScope:
    """The account, task, versions and annotator membership the work rows hang on."""

    user_id: uuid.UUID
    task_id: uuid.UUID
    config_version_id: uuid.UUID
    guideline_version_id: uuid.UUID
    membership_id: uuid.UUID


@dataclass(frozen=True)
class WorkChain:
    """The ids of one row of each annotation work table, written by ``write_chain``."""

    scope: TaskScope
    cycle_id: uuid.UUID
    trial_round_id: uuid.UUID
    snapshot_id: uuid.UUID
    run_id: uuid.UUID
    dataset_item_id: uuid.UUID
    assignment_id: uuid.UUID
    record_id: uuid.UUID


async def write_scope(engine: AsyncEngine, email: str) -> TaskScope:
    """Write and commit one account, one task and one active annotator membership."""
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        user = await add_user(db, email=email, plain=None)
        task = await add_task(db, created_by=user.id)
        membership = await add_membership(
            db, task_id=task.id, user_id=user.id, task_role="annotator"
        )
    assert task.current_guideline_version_id is not None
    return TaskScope(
        user_id=user.id,
        task_id=task.id,
        config_version_id=task.current_config_version_id,
        guideline_version_id=task.current_guideline_version_id,
        membership_id=membership.id,
    )


def cycle_row(scope: TaskScope, **overrides: Any) -> dict[str, Any]:
    """Return an open publication cycle of ``scope``'s task."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "cycle_no": 1,
        "dataset_version_id": uuid.uuid4(),
        "config_version_id": scope.config_version_id,
        "selection_seed": "seed",
        "selection_algorithm_version": "v1",
        "opened_at": WHEN,
    } | overrides


def trial_round_row(scope: TaskScope, cycle_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return the first dry-run round of the cycle."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "task_run_cycle_id": cycle_id,
        "round_no": 1,
        "guideline_version_id": scope.guideline_version_id,
        "sampling_value": 1,
        "created_by_user_id": scope.user_id,
        "created_at": WHEN,
    } | overrides


def snapshot_row(scope: TaskScope, cycle_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return a dry-run selection snapshot of the cycle."""
    return {
        "id": uuid.uuid4(),
        "task_run_cycle_id": cycle_id,
        "selection_seed": "seed",
        "selection_algorithm_version": "v1",
        "requested_sampling_value": 1,
        "target_agreement_overrides": {},
        "min_annotators": 2,
        "selection_manifest_ref": "manifest/example",
        "selected_item_digest": DIGEST,
        "locked_at": WHEN,
        "locked_by_user_id": scope.user_id,
    } | overrides


def run_row(
    scope: TaskScope,
    cycle_id: uuid.UUID,
    trial_round_id: uuid.UUID | None,
    snapshot_id: uuid.UUID,
    **overrides: Any,
) -> dict[str, Any]:
    """Return a dry run of the round, published with the given snapshot."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "task_run_cycle_id": cycle_id,
        "run_type": "dry_run",
        "trial_round_id": trial_round_id,
        "sample_snapshot_id": snapshot_id,
        "guideline_version_id": scope.guideline_version_id,
        "item_count": 1,
        "publication_idempotency_key": uuid.uuid4().hex,
        "publication_request_digest": DIGEST,
        "created_by_user_id": scope.user_id,
        "created_at": WHEN,
    } | overrides


def assignment_row(
    scope: TaskScope, run_id: uuid.UUID, dataset_item_id: uuid.UUID, **overrides: Any
) -> dict[str, Any]:
    """Return the first slot of the item, assigned to ``scope``'s annotator."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "task_run_id": run_id,
        "dataset_item_id": dataset_item_id,
        "slot_no": 1,
        "assignee_membership_id": scope.membership_id,
        "created_at": WHEN,
        "updated_at": WHEN,
    } | overrides


def record_row(
    scope: TaskScope, run_id: uuid.UUID, assignment_id: uuid.UUID, **overrides: Any
) -> dict[str, Any]:
    """Return a saved draft of the slot by ``scope``'s annotator."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "run_id": run_id,
        "assignment_id": assignment_id,
        "author_membership_id": scope.membership_id,
        "answer_payload": {"outputs": []},
        "version": 1,
        "status": "saved",
        "saved_at": WHEN,
    } | overrides


def history_row(
    scope: TaskScope, run_id: uuid.UUID, assignment_id: uuid.UUID, **overrides: Any
) -> dict[str, Any]:
    """Return a draft-saved history event of the slot by ``scope``'s annotator."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "run_id": run_id,
        "assignment_id": assignment_id,
        "event_no": 1,
        "actor_membership_id": scope.membership_id,
        "actor_task_role": "annotator",
        "action": "draft_saved",
        "reason": "",
        "occurred_at": WHEN,
    } | overrides


def submission_row(scope: TaskScope, run_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return a pending scoring job of the run, triggered by ``scope``'s membership."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "task_run_id": run_id,
        "submitted_by_membership_id": scope.membership_id,
        "idempotency_key": uuid.uuid4().hex,
        "request_digest": DIGEST,
        "created_at": WHEN,
    } | overrides


async def write_run(conn: AsyncConnection, scope: TaskScope) -> WorkChain:
    """Write a cycle, a round, a snapshot, a dry run, one item, one slot and one draft."""
    cycle = cycle_row(scope)
    trial_round = trial_round_row(scope, cycle["id"])
    snapshot = snapshot_row(scope, cycle["id"])
    run = run_row(scope, cycle["id"], trial_round["id"], snapshot["id"])
    item_id = uuid.uuid4()
    assignment = assignment_row(scope, run["id"], item_id)
    record = record_row(scope, run["id"], assignment["id"])
    await conn.execute(insert(TaskRunCycle), [cycle])
    await conn.execute(insert(TaskTrialRound), [trial_round])
    await conn.execute(insert(TaskSampleSnapshot), [snapshot])
    await conn.execute(insert(TaskRun), [run])
    await conn.execute(
        insert(TaskRunItem),
        [
            {
                "task_run_id": run["id"],
                "dataset_item_id": item_id,
                "task_run_cycle_id": cycle["id"],
                "list_position": 1,
            }
        ],
    )
    await conn.execute(insert(TaskAnnotationAssignment), [assignment])
    await conn.execute(insert(AnnotationRecord), [record])
    return WorkChain(
        scope=scope,
        cycle_id=cycle["id"],
        trial_round_id=trial_round["id"],
        snapshot_id=snapshot["id"],
        run_id=run["id"],
        dataset_item_id=item_id,
        assignment_id=assignment["id"],
        record_id=record["id"],
    )


async def write_chain(engine: AsyncEngine, email: str) -> WorkChain:
    """Write a task scope and one row of each of the nine annotation work tables."""
    scope = await write_scope(engine, email)
    async with engine.begin() as conn:
        chain = await write_run(conn, scope)
        await conn.execute(
            insert(AnnotationHistoryEvent),
            [
                history_row(
                    scope, chain.run_id, chain.assignment_id, annotation_record_id=chain.record_id
                )
            ],
        )
        await conn.execute(insert(Submission), [submission_row(scope, chain.run_id)])
    return chain
