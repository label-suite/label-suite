"""An annotator's last activity and the time of a role (annotation-submission D3).

``task_membership.updated_at`` says when the status of a role last changed, and whether a
submitted answer may still be changed is decided by it. So writing down that an annotator worked
moves only ``last_activity_at`` of the one row it is about.
"""

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import MembershipStatus, Task, TaskMembership
from app.modules.task.repository import AnnotationWorkRepository
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.task_lock import WAIT_SECONDS, held_task, until_one_waits

pytestmark = pytest.mark.integration

AT = datetime(2027, 1, 4, 9, 0, tzinfo=UTC)
"""When the annotator works."""


async def _rows(db: AsyncSession) -> dict[uuid.UUID, dict[str, Any]]:
    """Return every column of every membership as committed now."""
    await db.rollback()
    found = await db.execute(select(TaskMembership.__table__))
    return {row.id: dict(row._mapping) for row in found}


async def _touch(engine: AsyncEngine, task_id: uuid.UUID, user_id: uuid.UUID) -> uuid.UUID | None:
    """Do what a write of an answer does first, and commit when it may go on."""
    async with AsyncSession(engine) as session:
        touched = await AnnotationWorkRepository(session).touch_membership(
            task_id, user_id, "annotator", AT
        )
        await (session.rollback() if touched is None else session.commit())
    return touched


async def test_only_the_last_activity_of_the_annotator_role_changes(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 送出不改變角色的時間."""
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    ben = await add_user(account_db, email="ben@example.com", name="Ben")
    task = await add_task(account_db, created_by=ann.id)
    other_task = await add_task(account_db, created_by=ann.id)
    own = await add_membership(account_db, task_id=task.id, user_id=ann.id, task_role="annotator")
    await add_membership(account_db, task_id=task.id, user_id=ann.id, task_role="reviewer")
    await add_membership(account_db, task_id=task.id, user_id=ben.id, task_role="annotator")
    await add_membership(account_db, task_id=other_task.id, user_id=ann.id, task_role="annotator")
    own_id = own.id
    before = await _rows(account_db)

    touched = await _touch(migrated_engine, task.id, ann.id)

    assert touched == own_id
    assert await _rows(account_db) == before | {own_id: before[own_id] | {"last_activity_at": AT}}


@pytest.mark.parametrize("status", ["invited", "disabled", "removed"])
async def test_a_role_that_is_not_active_is_not_touched(
    account_db: AsyncSession, migrated_engine: AsyncEngine, status: MembershipStatus
) -> None:
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    task = await add_task(account_db, created_by=ann.id)
    await add_membership(account_db, task_id=task.id, user_id=ann.id, membership_status=status)
    before = await _rows(account_db)

    assert await _touch(migrated_engine, task.id, ann.id) is None
    assert await _rows(account_db) == before


async def test_a_role_of_an_archived_task_is_not_touched(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    task = await add_task(account_db, created_by=ann.id, archived_by=ann.id)
    await add_membership(account_db, task_id=task.id, user_id=ann.id, task_role="annotator")
    before = await _rows(account_db)

    assert await _touch(migrated_engine, task.id, ann.id) is None
    assert await _rows(account_db) == before


async def test_a_task_archived_while_the_row_is_awaited_is_noticed(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """PostgreSQL judges the task by the snapshot from before the wait, so it is asked again."""
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    task = await add_task(account_db, created_by=ann.id)
    own = await add_membership(account_db, task_id=task.id, user_id=ann.id, task_role="annotator")
    holding = (
        update(TaskMembership)
        .where(TaskMembership.id == own.id)
        .values(updated_at=TaskMembership.updated_at)
    )
    archiving = (
        update(Task).where(Task.id == task.id).values(archived_at=AT, archived_by_user_id=ann.id)
    )
    task_id, user_id = task.id, ann.id
    before = await _rows(account_db)

    async with held_task(migrated_engine, holding, archiving):
        touching = asyncio.create_task(_touch(migrated_engine, task_id, user_id))
        if migrated_engine.dialect.name != "sqlite":
            await until_one_waits(migrated_engine)
    touched = await asyncio.wait_for(touching, WAIT_SECONDS)

    assert touched is None
    assert await _rows(account_db) == before
