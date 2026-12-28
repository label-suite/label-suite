"""A project leader removed while their member change waits for the task's lock (spec
task-members; task-members-settings design D7; found by the publication races of #1146).

PostgreSQL re-reads the locked row after a wait but keeps the statement's snapshot for other
tables, so the lock's own ``EXISTS`` still saw the removed leader as a leader and let the
change through. The lock therefore looks again in a statement of its own.

A role's ``updated_at`` says when its status changed, and whether a submitted answer may still be
changed is decided by it (annotation-submission D3). So the clock is read after the row is
locked: a change that waited for a submission never says that it came before it.
"""

import asyncio
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditEvent
from app.core.db import get_db
from app.modules.task.models import TaskAnnotationAssignment, TaskMembership
from app.modules.task.repository import TaskMemberWriteRepository
from app.modules.task.service import TaskMemberService, get_task_member_service
from tests.conftest import TEST_DATABASE_URL
from tests.support.annotation_work import add_run, add_slot
from tests.support.publications import add_ready_task
from tests.support.task_authz import assert_status
from tests.support.task_lock import WAIT_SECONDS, held_task, start_waiting, touch
from tests.support.task_members import membership_path, status_path
from tests.support.task_settings import send

pytestmark = pytest.mark.integration

ASKED = datetime(2027, 1, 4, 9, 0, tzinfo=UTC)
"""When the change is asked for, while another transaction holds the member's row."""

RELEASED = ASKED + timedelta(seconds=5)
"""When that transaction lets go of the row."""


class SteppedClock:
    """A clock a test moves by hand."""

    def __init__(self) -> None:
        self.now = ASKED

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock(app: FastAPI) -> Iterator[SteppedClock]:
    """Serve the member changes with a clock that stands still until the test moves it."""
    stepped = SteppedClock()

    def service(db: Annotated[AsyncSession, Depends(get_db)]) -> TaskMemberService:
        return TaskMemberService(db, mail_configured=False, clock=stepped)

    # nosemgrep: label-suite-test-dependency-overrides -- T6 the clock
    app.dependency_overrides[get_task_member_service] = service
    yield stepped
    # nosemgrep: label-suite-test-dependency-overrides -- T6 the clock
    app.dependency_overrides.pop(get_task_member_service, None)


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
        disabling = await start_waiting(
            migrated_engine, send(task.leader, "PUT", path, {"status": "disabled"})
        )
    response = await disabling

    assert_status(response, 404, "NOT_FOUND")
    await account_db.commit()
    status = await account_db.scalar(
        select(TaskMembership.membership_status).where(TaskMembership.id == task.annotators[0])
    )
    assert status == "active"


@pytest.mark.parametrize(("change", "status"), [("disable", "disabled"), ("remove", "removed")])
async def test_a_change_that_waited_for_the_row_is_dated_after_the_wait(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    clock: SteppedClock,
    change: str,
    status: str,
) -> None:
    """The change, its audit record and the work it takes back all have the later time."""
    task = await add_ready_task(client, account_db)
    member = task.annotators[0]
    slot_id = await add_slot(account_db, await add_run(account_db, task.id), member)
    holding = (
        update(TaskMembership)
        .where(TaskMembership.id == member)
        .values(updated_at=TaskMembership.updated_at)
    )
    request = (
        send(task.leader, "PUT", status_path(task.id, member), {"status": "disabled"})
        if change == "disable"
        else task.leader.request("DELETE", membership_path(task.id, member), csrf=True)
    )

    async with held_task(migrated_engine, holding):
        changing = await start_waiting(migrated_engine, request)
        clock.now = RELEASED
    response = await asyncio.wait_for(changing, WAIT_SECONDS)

    assert response.is_success, response.text
    await account_db.rollback()
    stored = await account_db.execute(
        select(TaskMembership.membership_status, TaskMembership.updated_at).where(
            TaskMembership.id == member
        )
    )
    assert stored.one() == (status, RELEASED)
    slots = TaskAnnotationAssignment
    freed = await account_db.execute(
        select(slots.assignee_membership_id, slots.updated_at).where(slots.id == slot_id)
    )
    assert freed.one() == (None, RELEASED)
    recorded = await account_db.scalars(
        select(AuditEvent.occurred_at).where(AuditEvent.target_id == str(member))
    )
    assert recorded.all() == [RELEASED]


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_a_locked_member_can_still_be_named_by_new_rows(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """The lock holds back changes of the member and no foreign key that points at it."""
    task = await add_ready_task(client, account_db)
    member = task.annotators[0]
    run = await add_run(account_db, task.id)

    async with AsyncSession(migrated_engine) as holder:
        await TaskMemberWriteRepository(holder).lock_member(task.id, member)
        slot_id = await asyncio.wait_for(add_slot(account_db, run, member), WAIT_SECONDS)
        await holder.rollback()

    assert isinstance(slot_id, uuid.UUID)
