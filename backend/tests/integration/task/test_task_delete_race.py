"""Archiving a draft while another change holds the task (spec task-list "等待期間失去資格的人封存
不了草稿"; task-lifecycle design D7), and archiving a draft that already ran a trial round.

``held_task`` keeps the other transaction open and ``start_waiting`` sees the archive at the
lock before it is released. The archive has to decide by what is committed when it gets the
lock: PostgreSQL re-reads the task's row after a wait, but judges a condition on another table
by the snapshot from before it.
"""

import httpx
import pytest
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.task.models import AnnotationRecord, TaskAnnotationAssignment, TaskMembership
from tests.factories.tasks import add_task
from tests.support.annotation_work import WorkRun, add_record
from tests.support.member_audit import audit_events
from tests.support.publications import (
    add_ready_task,
    end_round,
    left_behind,
    published,
    stored_runs,
)
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, delete_task, sign_in, stored_task
from tests.support.task_lock import held_task, start_waiting, touch
from tests.support.trial_rounds import close_current_cycle

pytestmark = pytest.mark.integration


@pytest.mark.parametrize(
    ("also", "status", "code"),
    [
        pytest.param((), 404, "NOT_FOUND", id="等待時被移除的負責人"),
        pytest.param(("reviewer",), 403, "TASK_DELETE_FORBIDDEN", id="等待時只剩審核員角色"),
    ],
)
async def test_a_leader_removed_while_the_archive_waits_archives_nothing(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    also: tuple[str, ...],
    status: int,
    code: str,
) -> None:
    """Scenarios: 等待時被移除的負責人, 等待時只剩審核員角色."""
    task = await add_task(account_db, created_by=await add_creator(account_db))
    roles = [Role(task.id, "project_leader")]
    if also:
        roles.append(Role(task.id, "reviewer"))
    leader = await sign_in(client, account_db, "a@example.com", *roles)
    leaving = (
        update(TaskMembership)
        .where(
            TaskMembership.task_id == task.id,
            TaskMembership.task_role == "project_leader",
        )
        .values(membership_status="removed")
    )

    async with held_task(migrated_engine, touch(task.id), leaving):
        archiving = await start_waiting(migrated_engine, delete_task(leader, task.id))
    response = await archiving

    assert_status(response, status, code)
    stored = await stored_task(account_db, task.id)
    assert (stored.status, stored.archived_at, stored.archived_by_user_id) == ("draft", None, None)


async def test_a_task_published_while_the_archive_waits_is_not_archived(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 等待時任務離開草稿."""
    task = await add_task(account_db, created_by=await add_creator(account_db))
    leader = await sign_in(client, account_db, "a@example.com", Role(task.id, "project_leader"))

    async with held_task(migrated_engine, touch(task.id, status="dry_run_in_progress")):
        archiving = await start_waiting(migrated_engine, delete_task(leader, task.id))
    response = await archiving

    assert_status(response, 409, "TASK_NOT_DRAFT")
    stored = await stored_task(account_db, task.id)
    assert (stored.status, stored.archived_at) == ("dry_run_in_progress", None)


async def test_a_draft_that_ran_a_round_is_archived_with_everything_it_holds(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
) -> None:
    """Scenario: 封存有回合資料的草稿."""
    task = await add_ready_task(audit_client, audit_db)
    await published(task)
    (run,) = await stored_runs(audit_db, task.id)
    slot_id = await audit_db.scalar(
        select(TaskAnnotationAssignment.id)
        .where(TaskAnnotationAssignment.assignee_membership_id == task.annotators[0])
        .limit(1)
    )
    assert slot_id is not None
    work = WorkRun(task.id, run.cycle.id, run.run.id)
    await add_record(audit_db, work, slot_id, task.annotators[0], status="submitted")
    await end_round(audit_db, task.id)
    await close_current_cycle(audit_db, task.id)
    before = await left_behind(audit_db)

    response = await delete_task(task.leader, task.id)

    assert response.status_code == 204, response.text
    listed = await task.leader.request("GET", "/api/v1/tasks")
    assert [item["id"] for item in listed.json()["data"]["items"]] == []
    assert await left_behind(audit_db) == before
    assert await audit_db.scalar(select(func.count()).select_from(AnnotationRecord)) == 1


async def test_two_archives_at_once_write_one_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[03-01-S79] Scenario: 同時封存同一個任務只有一筆事件."""
    task = await add_task(audit_db, created_by=await add_creator(audit_db))
    leader = await sign_in(audit_client, audit_db, "a@example.com", Role(task.id, "project_leader"))
    admin = await sign_in(audit_client, audit_db, "admin@example.com", system_role="super_admin")

    async with held_task(migrated_engine, touch(task.id)):
        one = await start_waiting(migrated_engine, delete_task(leader, task.id))
        other = await start_waiting(migrated_engine, delete_task(admin, task.id))
    responses = (await one, await other)

    assert sorted(response.status_code for response in responses) == [204, 404]
    (event,) = await audit_events(audit_db)
    assert event.action == "task.archived"
    assert event.actor_user_id == (await stored_task(audit_db, task.id)).archived_by_user_id
