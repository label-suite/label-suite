"""The audit record of archiving a task (spec task-list "刪除把草稿任務移到封存" and
"封存的稽核事件寫不成時不封存"; design D2).

An archive writes one ``task.archived`` in its own transaction, by the account that sent the
delete and at the time the task was archived. A refused delete writes none, and a record that
cannot be written leaves the draft in place.
"""

import uuid
from collections.abc import Callable
from contextlib import AbstractContextManager

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.tasks import add_task
from tests.support.failing_writes import failing_commit
from tests.support.member_audit import audit_events, refusing_audit
from tests.support.profile import assert_error
from tests.support.task_list import (
    Role,
    add_creator,
    delete_task,
    item_ids,
    list_tasks,
    sign_in,
    stored_task,
    user_id_of,
)

pytestmark = pytest.mark.integration

Failure = Callable[[FastAPI], AbstractContextManager[None]]


def _commit_fails(app: FastAPI) -> AbstractContextManager[None]:
    return failing_commit(app.state.engine.sync_engine)


@pytest.mark.parametrize("system_role", ["user", "super_admin"])
async def test_an_archive_writes_one_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, system_role: str
) -> None:
    """[03-01-S79] By the project leader, and by an administrator without a role in the task."""
    task = await add_task(audit_db, created_by=await add_creator(audit_db), name="CANARY-task")
    roles = [Role(task.id, "project_leader")] if system_role == "user" else []
    actor = await sign_in(audit_client, audit_db, "a@example.com", *roles, system_role=system_role)

    assert (await delete_task(actor, task.id)).status_code == 204

    (event,) = await audit_events(audit_db)
    actor_id = await user_id_of(audit_db, "a@example.com")
    assert (event.actor_user_id, event.actor_role) == (actor_id, system_role)
    assert (event.action, event.task_id) == ("task.archived", task.id)
    assert (event.target_type, event.target_id) == ("task", str(task.id))
    assert event.payload_summary == {"changes": {}, "details": {}}
    assert event.pii_values is None
    stored = await stored_task(audit_db, task.id)
    assert event.occurred_at == stored.archived_at
    assert stored.archived_by_user_id == actor_id


async def test_a_refused_delete_writes_no_record(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[03-01-S80] (2) on a dry run, and without the right, the task or an open task."""
    creator = await add_creator(audit_db)
    running = await add_task(audit_db, created_by=creator, status="dry_run_in_progress")
    reviewed = await add_task(audit_db, created_by=creator)
    archived = await add_task(audit_db, created_by=creator, archived_by=creator)
    member = await sign_in(
        audit_client,
        audit_db,
        "a@example.com",
        Role(running.id, "project_leader"),
        Role(reviewed.id, "reviewer"),
        Role(archived.id, "project_leader"),
    )

    assert_error(await delete_task(member, running.id), 409, "TASK_NOT_DRAFT")
    assert_error(await delete_task(member, reviewed.id), 403, "TASK_DELETE_FORBIDDEN")
    assert_error(await delete_task(member, archived.id), 404, "NOT_FOUND")
    assert_error(await delete_task(member, uuid.uuid4()), 404, "NOT_FOUND")

    assert await audit_events(audit_db) == []


@pytest.mark.parametrize("failure", [refusing_audit, _commit_fails], ids=["refused", "commit"])
async def test_an_archive_that_cannot_be_recorded_does_not_happen(
    app: FastAPI, audit_client: httpx.AsyncClient, audit_db: AsyncSession, failure: Failure
) -> None:
    """[03-01-S81] (API half) ``500``; the draft is still listed and a later delete succeeds."""
    task = await add_task(audit_db, created_by=await add_creator(audit_db), name="CANARY-task")
    leader = await sign_in(audit_client, audit_db, "a@example.com", Role(task.id, "project_leader"))

    with failure(app):
        response = await delete_task(leader, task.id)

    assert_error(response, 500, "INTERNAL_ERROR")
    assert "CANARY" not in response.text and "task.archived" not in response.text
    stored = await stored_task(audit_db, task.id)
    assert (stored.archived_at, stored.archived_by_user_id) == (None, None)
    assert await audit_events(audit_db) == []
    assert item_ids(await list_tasks(leader)) == [task.id]
    assert (await delete_task(leader, task.id)).status_code == 204
    assert [event.action for event in await audit_events(audit_db)] == ["task.archived"]
