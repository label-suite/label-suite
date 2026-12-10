"""Why ``DELETE /api/v1/tasks/{taskId}`` refuses, in its fixed order (spec task-list "刪除依
固定順序回報被擋下的原因"; api-contract §deleteTask 錯誤表; clarification D13, P6).

After the ``task.list.view`` cell: a ``taskId`` that is not a UUID is ``422``; a task that
does not exist or is archived is ``404``; a platform member without any effective role in
it gets the same ``404``; one with a role but not project leader gets ``403
TASK_DELETE_FORBIDDEN``; a task that is not a draft is ``409 TASK_NOT_DRAFT``. A refusal
changes nothing, and no message names the task or the caller's role.
"""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.task.models import Task
from tests.factories.tasks import add_task
from tests.support.profile import assert_error, set_cell
from tests.support.task_list import Role, add_creator, delete_task, sign_in, stored_task

pytestmark = pytest.mark.integration

NAME = "Guarded draft"


async def _unchanged(db: AsyncSession, task_id: uuid.UUID, status: str = "draft") -> None:
    task = await stored_task(db, task_id)
    assert (task.status, task.archived_at, task.archived_by_user_id) == (status, None, None)


def _no_details(response: httpx.Response) -> None:
    for word in (NAME, "project_leader", "reviewer", "annotator"):
        assert word not in response.text


async def test_a_reviewer_is_not_allowed_to_delete(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 不是專案負責人時被擋下."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name=NAME)
    reviewer = await sign_in(client, account_db, "c@example.com", Role(t1.id, "reviewer"))

    response = await delete_task(reviewer, t1.id)

    assert_error(response, 403, "TASK_DELETE_FORBIDDEN")
    _no_details(response)
    await _unchanged(account_db, t1.id)


async def test_lost_leadership_is_reported_before_the_status(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S61] (API half) A removed leader who is still a reviewer, on a dry run: ``403``."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name=NAME, status="dry_run_in_progress")
    member = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(t1.id, "project_leader", "removed"),
        Role(t1.id, "reviewer"),
    )

    response = await delete_task(member, t1.id)

    assert_error(response, 403, "TASK_DELETE_FORBIDDEN")
    await _unchanged(account_db, t1.id, "dry_run_in_progress")


async def test_a_leader_of_a_task_moved_on_gets_not_a_draft(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S75] (API half) The task was pushed to dry run: ``409 TASK_NOT_DRAFT``."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name=NAME, status="dry_run_in_progress")
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))

    response = await delete_task(leader, t1.id)

    assert_error(response, 409, "TASK_NOT_DRAFT")
    _no_details(response)
    await _unchanged(account_db, t1.id, "dry_run_in_progress")


async def test_no_effective_role_is_the_same_not_found_as_no_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有任何有效角色時回找不到."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name=NAME)
    member = await sign_in(
        client, account_db, "a@example.com", Role(t1.id, "project_leader", "removed")
    )

    removed = await delete_task(member, t1.id)
    missing = await delete_task(member, uuid.uuid4())

    first = assert_error(removed, 404, "NOT_FOUND")
    second = assert_error(missing, 404, "NOT_FOUND")
    assert first["message"] == second["message"]
    _no_details(removed)
    await _unchanged(account_db, t1.id)


async def test_an_archived_task_is_not_found_on_a_second_delete(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 已封存的任務再刪回找不到."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name=NAME)
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    assert (await delete_task(admin, t1.id)).status_code == 204
    first = await stored_task(account_db, t1.id)
    archived = (first.archived_at, first.archived_by_user_id)

    assert_error(await delete_task(admin, t1.id), 404, "NOT_FOUND")

    again = await stored_task(account_db, t1.id)
    assert (again.archived_at, again.archived_by_user_id) == archived


async def test_a_task_that_is_not_a_draft_is_refused_for_both_roles(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 不是草稿時回狀態不允許 (a project leader and a system administrator)."""
    creator = await add_creator(account_db)
    t2 = await add_task(account_db, created_by=creator, status="dry_run_in_progress")
    t3 = await add_task(account_db, created_by=creator, status="official_run_in_progress")
    leader = await sign_in(client, account_db, "a@example.com", Role(t2.id, "project_leader"))
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    assert_error(await delete_task(leader, t2.id), 409, "TASK_NOT_DRAFT")
    assert_error(await delete_task(admin, t3.id), 409, "TASK_NOT_DRAFT")

    await _unchanged(account_db, t2.id, "dry_run_in_progress")
    await _unchanged(account_db, t3.id, "official_run_in_progress")


async def test_a_task_id_that_is_not_a_uuid_is_rejected(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 任務識別碼格式錯誤."""
    member = await sign_in(client, account_db, "a@example.com")

    body = assert_error(await delete_task(member, "not-a-uuid"), 422, "VALIDATION_FAILED")

    assert [(e["location"], e["field"]) for e in body["errors"]] == [("path", "taskId")]


async def test_a_closed_list_cell_refuses_every_delete_first(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 那一格關掉時四個端點都被拒絕 (``deleteTask``) and 無效參數也回 403."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name=NAME)
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))
    await set_cell(matrix_db, "user", "task.list.view", False)

    assert_error(await delete_task(leader, t1.id), 403, "PERMISSION_DENIED")
    assert_error(await delete_task(leader, "not-a-uuid"), 403, "PERMISSION_DENIED")
    await _unchanged(account_db, t1.id)


async def test_a_failed_commit_leaves_the_draft_in_place(
    client: httpx.AsyncClient, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[03-01-S43] (API half) The archive's commit fails: ``500``, and the draft stays open.

    ``AsyncSession.commit`` (SQLAlchemy, an external-library boundary, T6) raises only
    while the delete request runs; a fresh session then reads the committed row.
    """
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name=NAME)
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))

    commits: list[AsyncSession] = []

    async def unreachable(self: AsyncSession, *_: Any, **__: Any) -> None:
        commits.append(self)
        raise OperationalError("COMMIT", {}, Exception("connection lost"))

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(AsyncSession, "commit", unreachable)
        response = await delete_task(leader, t1.id)

    body = response.json()
    assert len(commits) == 1
    assert response.status_code == 500, response.text
    assert (body["success"], body["code"], body["data"]) == (False, "INTERNAL_ERROR", None)
    _no_details(response)
    async with async_sessionmaker(migrated_engine)() as fresh:
        row = (
            await fresh.execute(
                select(Task.status, Task.archived_at, Task.archived_by_user_id).where(
                    Task.id == t1.id
                )
            )
        ).one()
    assert tuple(row) == ("draft", None, None)
