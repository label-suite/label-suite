"""An annotator's last activity and the time of a role (annotation-submission D3).

``task_membership.updated_at`` says when the status of a role last changed, and whether a
submitted answer may still be changed is decided by it. So writing down that an annotator worked
moves only ``last_activity_at`` of the one row it is about, and what is read for that decision are
the account's other roles in the task.
"""

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.answer_lock_rules import OtherRole
from app.modules.task.models import MembershipStatus, Task, TaskMembership
from app.modules.task.repository import AnnotationWriteRepository, TaskMembershipRepository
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
        touched = await AnnotationWriteRepository(session).touch_membership(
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


@pytest.mark.parametrize("lock", [False, True])
async def test_the_other_roles_are_those_of_this_account_in_this_task(
    account_db: AsyncSession, lock: bool
) -> None:
    """In the order of the ids, so that two who lock several of them never wait for each other."""
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    ben = await add_user(account_db, email="ben@example.com", name="Ben")
    task = await add_task(account_db, created_by=ann.id)
    other_task = await add_task(account_db, created_by=ann.id)
    roles: list[tuple[TaskRole, MembershipStatus]] = [
        ("reviewer", "removed"),
        ("reviewer", "disabled"),
        ("project_leader", "active"),
    ]
    expected = [
        await add_membership(
            account_db,
            task_id=task.id,
            user_id=ann.id,
            task_role=role,
            membership_status=status,
        )
        for role, status in roles
    ]
    await add_membership(account_db, task_id=task.id, user_id=ann.id, task_role="annotator")
    await add_membership(account_db, task_id=task.id, user_id=ben.id, task_role="reviewer")
    await add_membership(account_db, task_id=other_task.id, user_id=ann.id, task_role="reviewer")

    found = await TaskMembershipRepository(account_db).other_roles(task.id, ann.id, for_update=lock)

    assert found == [
        OtherRole(each.membership_status, each.updated_at)
        for each in sorted(expected, key=lambda each: each.id.hex)
    ]


async def test_an_invitation_is_no_other_role(account_db: AsyncSession) -> None:
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    task = await add_task(account_db, created_by=ann.id)
    await add_membership(
        account_db,
        task_id=task.id,
        user_id=ann.id,
        task_role="reviewer",
        membership_status="invited",
    )

    assert (
        await TaskMembershipRepository(account_db).other_roles(task.id, ann.id, for_update=False)
        == []
    )


async def test_a_locked_role_is_read_as_it_is_after_the_wait(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 停用角色與送出同時發生. What was read before the wait would be out of date."""
    ann = await add_user(account_db, email="ann@example.com", name="Ann")
    task = await add_task(account_db, created_by=ann.id)
    role = await add_membership(account_db, task_id=task.id, user_id=ann.id, task_role="reviewer")
    disabling = (
        update(TaskMembership)
        .where(TaskMembership.id == role.id)
        .values(membership_status="disabled", updated_at=AT)
    )
    task_id, user_id = task.id, ann.id

    async def read() -> list[OtherRole]:
        async with AsyncSession(migrated_engine) as session:
            await AnnotationWriteRepository(session).touch_membership(
                task_id, user_id, "annotator", AT
            )
            return await TaskMembershipRepository(session).other_roles(
                task_id, user_id, for_update=True
            )

    async with held_task(migrated_engine, disabling):
        reading = asyncio.create_task(read())
        if migrated_engine.dialect.name != "sqlite":
            await until_one_waits(migrated_engine)
    found = await asyncio.wait_for(reading, WAIT_SECONDS)

    assert found == [OtherRole("disabled", AT)]
