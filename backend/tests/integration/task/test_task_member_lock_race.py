"""A project leader removed while their member change waits for the task's lock (spec
task-members; task-members-settings design D7; found by the publication races of #1146).

PostgreSQL re-reads the locked row after a wait but keeps the statement's snapshot for other
tables, so the lock's own ``EXISTS`` still saw the removed leader as a leader and let the
change through. The lock therefore looks again in a statement of its own.
"""

import asyncio

import httpx
import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import TaskMembership
from tests.support.publications import add_ready_task
from tests.support.task_authz import assert_status
from tests.support.task_lock import held_task, touch, until_one_waits
from tests.support.task_members import status_path
from tests.support.task_settings import send

pytestmark = pytest.mark.integration


async def test_a_leader_removed_while_waiting_changes_no_member(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    task = await add_ready_task(client, account_db)
    leaving = (
        update(TaskMembership)
        .where(TaskMembership.task_id == task.id, TaskMembership.task_role == "project_leader")
        .values(membership_status="removed")
    )
    path = status_path(task.id, task.annotators[0])

    async with held_task(migrated_engine, touch(task.id), leaving):
        disabling = asyncio.create_task(send(task.leader, "PUT", path, {"status": "disabled"}))
        await until_one_waits(migrated_engine)
        assert not disabling.done()
    response = await disabling

    assert_status(response, 404, "NOT_FOUND")
    await account_db.commit()
    status = await account_db.scalar(
        select(TaskMembership.membership_status).where(TaskMembership.id == task.annotators[0])
    )
    assert status == "active"
