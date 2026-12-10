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
    TaskMembership,
)
from app.modules.task.statuses import TaskStatus

DEFAULT_CONFIG: dict[str, Any] = {"input_type": "single", "outputs": ["single_label"]}
"""A small made-up configuration; its keys follow data-table-dictionary ``config_payload``,
and every entry of ``outputs`` is a key of the output-type catalog."""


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
) -> Task:
    """Insert and commit a task together with its first configuration version.

    Both ids are allocated up front and both rows are written in one transaction, so the
    deferred composite foreign key from the task to its current version holds on commit. No
    relationship ties the two models, so the unit of work does not order their inserts; the
    task is flushed first because the version's ``task_id`` is checked at once.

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

    Returns:
        The committed task.
    """
    payload = dict(DEFAULT_CONFIG if config is None else config)
    if outputs is not None:
        payload["outputs"] = list(outputs)
    task_id = uuid.uuid4()
    version_id = uuid.uuid4()
    task = Task(
        id=task_id,
        created_by_user_id=created_by,
        current_config_version_id=version_id,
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
        content_digest=hashlib.sha256(
            json.dumps(payload, sort_keys=True).encode("utf-8")
        ).hexdigest(),
    )
    db.add(task)
    await db.flush()
    db.add(version)
    await db.commit()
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
