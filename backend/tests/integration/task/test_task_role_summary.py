"""The signed-in caller's task roles (spec task-role-summary "任務角色彙總只回登入者自己生效中的
角色名稱"; api-contract §getTaskRoleSummary; clarification Q10).

Only effective roles count: an active membership of a task that is not archived; a
completed task counts. The answer is the distinct role names in the fixed order, with no
task named, and it ignores the permission matrix.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.tasks import add_task
from tests.support.task_authz import assert_status
from tests.support.task_list import Role, add_creator, set_task_cell, sign_in, user_id_of
from tests.support.task_members import add_invitation

pytestmark = pytest.mark.integration

PATH = "/api/v1/task-role-summary"


async def test_only_effective_roles_count_in_the_fixed_order(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 審核員看到審核作業 (the server half)."""
    creator = await add_creator(account_db)
    open_task = await add_task(account_db, created_by=creator, name="Open secret")
    other = await add_task(account_db, created_by=creator)
    removed = await add_task(account_db, created_by=creator)
    archived = await add_task(account_db, created_by=creator, archived_by=creator)
    completed = await add_task(account_db, created_by=creator, status="completed")
    member = await sign_in(
        client,
        account_db,
        "m@example.com",
        Role(open_task.id, "reviewer"),
        Role(other.id, "reviewer", "disabled"),
        Role(removed.id, "project_leader", "removed"),
        Role(archived.id, "project_leader"),
        Role(completed.id, "annotator"),
        Role(other.id, "annotator", "invited"),
    )
    await add_invitation(account_db, open_task.id, "m@example.com", "annotator", creator)

    response = await member.request("GET", PATH)

    assert response.status_code == 200, response.text
    assert response.json()["data"] == {"heldRoles": ["reviewer", "annotator"]}
    assert response.headers["Cache-Control"] == "private, no-store"
    for word in ("Open secret", str(open_task.id), str(completed.id)):
        assert word not in response.text


async def test_roles_held_in_several_tasks_appear_once_leader_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_creator(account_db)
    first = await add_task(account_db, created_by=creator)
    second = await add_task(account_db, created_by=creator)
    member = await sign_in(
        client,
        account_db,
        "m@example.com",
        Role(first.id, "annotator"),
        Role(second.id, "annotator"),
        Role(second.id, "project_leader"),
    )

    response = await member.request("GET", PATH)

    assert response.json()["data"]["heldRoles"] == ["project_leader", "annotator"]


async def test_no_role_is_an_empty_list_and_the_matrix_does_not_matter(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    creator = await add_creator(account_db)
    task = await add_task(account_db, created_by=creator)
    nobody = await sign_in(client, account_db, "n@example.com")
    reviewer = await sign_in(client, account_db, "r@example.com", Role(task.id, "reviewer"))
    await set_task_cell(matrix_db, "reviewer", "task.detail.view", False)

    assert (await nobody.request("GET", PATH)).json()["data"] == {"heldRoles": []}
    assert (await reviewer.request("GET", PATH)).json()["data"] == {"heldRoles": ["reviewer"]}
    assert await user_id_of(account_db, "r@example.com")


async def test_a_caller_must_be_signed_in(client: httpx.AsyncClient) -> None:
    assert_status(await client.get(PATH), 401, "AUTH_REQUIRED")
