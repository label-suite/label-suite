"""Raw rows of the nine annotation work tables, for the schema and migration tests.

The rows are written with ``write_rows``, which asks the database for its columns, so nothing
in the application stands between the write and the constraint under test and a column that is
added later does not matter. ``write_chain`` writes one account, one task with its
first configuration and guideline versions and one annotator membership, then one row of
each annotation work table on top of them. Each ``*_row`` function returns a complete,
valid row that a test overrides key by key to make it invalid.

These rows only exercise the schema; the service-level helper that the handover tests use
is ``tests/support/annotation_work.py``. The writers also work one or more revisions below
head, where the migration tests start: a cycle then names the version the stand-in dataset
made up for its task, as the application did before datasets could be imported.
The file has no ``test_`` prefix, so pytest does not collect it.
"""

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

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
from tests.factories.tasks import EMPTY_GUIDELINE
from tests.integration.dataset_rows import write_user, write_version
from tests.integration.revision_rows import write_rows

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

LATER_WORK_TABLES = frozenset(
    {"task_trial_iaa_result", "task_annotation_exclusion", "task_member_invitation_trace"}
)
"""The tables of the task module that later revisions added next to the nine."""


@dataclass(frozen=True)
class TaskScope:
    """The account, task, versions and annotator membership the work rows hang on."""

    user_id: uuid.UUID
    task_id: uuid.UUID
    config_version_id: uuid.UUID
    guideline_version_id: uuid.UUID
    membership_id: uuid.UUID
    dataset_version_id: uuid.UUID = field(default_factory=uuid.uuid4)
    dataset_item_id: uuid.UUID = field(default_factory=uuid.uuid4)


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


STAND_IN_NAMESPACE = uuid.UUID("9d0c6d7e-5b0e-4f3b-8a51-0f6f1c7f1146")


def stand_in_version(task_id: uuid.UUID) -> uuid.UUID:
    """Return the version the stand-in dataset made up for a task (#1146)."""
    return uuid.uuid5(STAND_IN_NAMESPACE, str(task_id))


async def write_scope(
    engine: AsyncEngine, email: str, *, status: str = "draft", dataset: bool = False
) -> TaskScope:
    """Write and commit one account, one task and one active annotator membership.

    Args:
        engine: The test database.
        email: The account's address.
        status: The task's status.
        dataset: Write a sealed dataset for the cycles of the scope; needs its tables.
            Without it the scope names the stand-in's version, which nothing stores.
    """
    task_id, config_id, guideline_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    version_id, item_id = stand_in_version(task_id), uuid.uuid4()
    membership_id = uuid.uuid4()
    user_id = await write_user(engine, email)
    async with engine.begin() as conn:
        task = {
            "id": task_id,
            "created_by_user_id": user_id,
            "current_config_version_id": config_id,
            "current_guideline_version_id": guideline_id,
            "sampling_value": 1,
            "name": "Made-up task",
            "status": status,
            "created_at": WHEN,
            "updated_at": WHEN,
        }
        config = {
            "id": config_id,
            "task_id": task_id,
            "version_no": 1,
            "config_payload": {"outputs": ["single_label"]},
            "content_digest": DIGEST,
            "created_at": WHEN,
        }
        guideline = {
            "id": guideline_id,
            "task_id": task_id,
            "version_no": 1,
            "content_digest": DIGEST,
            "created_at": WHEN,
            **EMPTY_GUIDELINE,
        }
        membership = {
            "id": membership_id,
            "task_id": task_id,
            "user_id": user_id,
            "task_role": "annotator",
            "membership_status": "active",
            "created_at": WHEN,
            "updated_at": WHEN,
        }
        await write_rows(conn, "task", [task])
        await write_rows(conn, "task_config_version", [config])
        await write_rows(conn, "task_guideline_version", [guideline])
        await write_rows(conn, "task_membership", [membership])
    if dataset:
        written = await write_version(engine, user_id, sealed=True)
        version_id, item_id = written.version_id, written.item_id
    return TaskScope(
        user_id=user_id,
        task_id=task_id,
        config_version_id=config_id,
        guideline_version_id=guideline_id,
        membership_id=membership_id,
        dataset_version_id=version_id,
        dataset_item_id=item_id,
    )


def cycle_row(scope: TaskScope, **overrides: Any) -> dict[str, Any]:
    """Return an open publication cycle of ``scope``'s task."""
    return {
        "id": uuid.uuid4(),
        "task_id": scope.task_id,
        "cycle_no": 1,
        "dataset_version_id": scope.dataset_version_id,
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
    cycle = cycle_row(scope, rejection_reason="")
    trial_round = trial_round_row(scope, cycle["id"], iaa_computation_status="pending")
    snapshot = snapshot_row(scope, cycle["id"])
    run = run_row(scope, cycle["id"], trial_round["id"], snapshot["id"])
    item_id = scope.dataset_item_id
    assignment = assignment_row(scope, run["id"], item_id)
    record = record_row(scope, run["id"], assignment["id"])
    item = {
        "task_run_id": run["id"],
        "dataset_item_id": item_id,
        "task_run_cycle_id": cycle["id"],
        "list_position": 1,
    }
    await write_rows(conn, "task_run_cycle", [cycle])
    await write_rows(conn, "task_trial_round", [trial_round])
    await write_rows(conn, "task_sample_snapshot", [snapshot])
    await write_rows(conn, "task_run", [run])
    await write_rows(conn, "task_run_item", [item])
    await write_rows(conn, "task_annotation_assignment", [assignment])
    await write_rows(conn, "annotation_record", [record])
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


async def write_chain(engine: AsyncEngine, email: str, *, dataset: bool = False) -> WorkChain:
    """Write a task scope and one row of each of the nine annotation work tables.

    ``dataset`` is ``write_scope``'s: needed from the dataset revision on, impossible below it.
    """
    scope = await write_scope(engine, email, dataset=dataset)
    async with engine.begin() as conn:
        chain = await write_run(conn, scope)
        event = history_row(
            scope, chain.run_id, chain.assignment_id, annotation_record_id=chain.record_id
        )
        await write_rows(conn, "annotation_history_event", [event])
        submission = submission_row(scope, chain.run_id, status="pending")
        await write_rows(conn, "submission", [submission])
    return chain
