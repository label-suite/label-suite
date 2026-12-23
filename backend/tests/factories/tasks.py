"""Shared helpers for tests that need tasks and task memberships in the database.

Rows are written through the ORM, the way task creation and member management will write
them; nothing here bypasses a database constraint. The data is made up and holds no
ground-truth answer (Hard Rule 6).
"""

import hashlib
import json
import uuid
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import (
    MembershipStatus,
    Task,
    TaskConfigVersion,
    TaskGuidelineVersion,
    TaskMembership,
)
from app.modules.task.statuses import TaskStatus

DEFAULT_CONFIG: dict[str, Any] = {"input_type": "single", "outputs": ["single_label"]}
"""A small made-up configuration; its keys follow data-table-dictionary ``config_payload``,
and every entry of ``outputs`` is a key of the output-type catalog."""

EMPTY_GUIDELINE: dict[str, Any] = {
    "annotator_guideline_text": "",
    "annotator_guideline_assets": [],
    "reviewer_guideline_text": "",
    "reviewer_guideline_assets": [],
}
"""The content of guideline version 1 when step four of task creation is left empty."""


def _digest(value: dict[str, Any]) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode("utf-8")).hexdigest()


async def add_task(
    db: AsyncSession,
    *,
    created_by: uuid.UUID,
    name: str = "Sentiment review",
    status: TaskStatus = "draft",
    archived_by: uuid.UUID | None = None,
    config: dict[str, Any] | None = None,
    outputs: Sequence[str] | None = None,
    updated_at: datetime | None = None,
    sampling_value: int = 1,
    isolation_enabled: bool = True,
    force_guideline: bool = False,
) -> Task:
    """Insert and commit a task with its first configuration and guideline versions.

    All three ids are allocated up front and the rows are written in one transaction, so
    the deferred composite foreign keys from the task to its current versions hold on
    commit. No relationship ties the models, so the unit of work does not order their
    inserts; the task is flushed first because each version's ``task_id`` is checked at
    once. Guideline version 1 is empty, as when step four of task creation is left empty.

    Args:
        db: The session to write with; it is committed.
        created_by: Account recorded as the creator.
        name: Task name.
        status: Task status.
        archived_by: When given, the task is archived by this account now.
        config: The first configuration; ``DEFAULT_CONFIG`` when omitted.
        outputs: When given, replaces ``outputs`` of the configuration: output-type keys
            in the task's order.
        updated_at: When given, the task's ``updated_at``; now when omitted.
        sampling_value: Records sampled per round.
        isolation_enabled: Whether data isolation is on.
        force_guideline: Whether the guideline is shown before annotating starts.

    Returns:
        The committed task.
    """
    payload = dict(DEFAULT_CONFIG if config is None else config)
    if outputs is not None:
        payload["outputs"] = list(outputs)
    task_id = uuid.uuid4()
    version_id = uuid.uuid4()
    guideline_id = uuid.uuid4()
    task = Task(
        id=task_id,
        created_by_user_id=created_by,
        current_config_version_id=version_id,
        current_guideline_version_id=guideline_id,
        sampling_value=sampling_value,
        isolation_enabled=isolation_enabled,
        force_guideline=force_guideline,
        name=name,
        status=status,
        archived_at=None if archived_by is None else datetime.now(UTC),
        archived_by_user_id=archived_by,
        **({} if updated_at is None else {"updated_at": updated_at}),
    )
    version = TaskConfigVersion(
        id=version_id,
        task_id=task_id,
        version_no=1,
        config_payload=payload,
        content_digest=_digest(payload),
    )
    guideline = TaskGuidelineVersion(
        id=guideline_id,
        task_id=task_id,
        version_no=1,
        annotator_guideline_text="",
        annotator_guideline_assets=[],
        reviewer_guideline_text="",
        reviewer_guideline_assets=[],
        content_digest=_digest(EMPTY_GUIDELINE),
    )
    db.add(task)
    await db.flush()
    db.add_all([version, guideline])
    await db.commit()
    return task


OLD_DRAFT_CONFIG: dict[str, Any] = {
    "categories": ["classification"],
    "input_type": "single_item",
    "outputs": ["single_label"],
    "output_configs": {
        "single_label": {
            "label_options": [
                {"name": "positive", "color": "#10B981"},
                {"name": "negative", "color": "#EF4444"},
            ],
            "allow_bypass": True,
        }
    },
    "field_role_map": {"text": "input", "label": "output"},
    "list_title": None,
    "thread_field_map": None,
    "row_source": [],
    "dataset_record_count": 100,
}
"""What the New Task page stored before it sent a dataset: a declared count and no order."""


async def add_draft_without_dataset(db: AsyncSession, leader_id: uuid.UUID) -> Task:
    """Insert and commit a draft from before a task had a dataset, led by its creator.

    Only for the tests of such old drafts: every other task has a dataset, because the API is
    going to refuse to create one without (#1200).
    """
    task = await add_task(db, created_by=leader_id, config=OLD_DRAFT_CONFIG, sampling_value=12)
    await add_membership(db, task_id=task.id, user_id=leader_id, task_role="project_leader")
    return task


async def add_membership(
    db: AsyncSession,
    *,
    task_id: uuid.UUID,
    user_id: uuid.UUID,
    task_role: TaskRole = "annotator",
    membership_status: MembershipStatus = "active",
) -> TaskMembership:
    """Insert and commit one task membership; ``removed`` rows are allowed too.

    Args:
        db: The session to write with; it is committed.
        task_id: Task the role is held in.
        user_id: Account that holds the role.
        task_role: Task role.
        membership_status: Member status.

    Returns:
        The committed membership.
    """
    membership = TaskMembership(
        id=uuid.uuid4(),
        task_id=task_id,
        user_id=user_id,
        task_role=task_role,
        membership_status=membership_status,
    )
    db.add(membership)
    await db.commit()
    return membership
