"""Task-scoped step 3 on the real matrix (task-layer-authz design D8).

Members are written to the test database and read by the real ``TaskRoleReader``; the
matrix is the migrated one, changed per test through ``matrix_db`` and restored afterwards,
so PostgreSQL runs that share one database never carry a changed matrix on. Covers spec
``permission-authorization`` "任務層的格關掉後下一次操作被拒", a task-scoped key outside the
whitelist, a missing task-layer cell and a missing matrix version row.
"""

import httpx
import pytest
from sqlalchemy import ColumnElement, and_, delete, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from tests.authz_probe import task_path, unknown_task_key_path
from tests.support.task_authz import (
    Tasks,
    add_tasks,
    assert_granted,
    assert_no_answer,
    assert_status,
    get,
    sign_in_member,
)

pytestmark = pytest.mark.integration

VIEW = "task.detail.view"


@pytest.fixture
async def tasks(account_db: AsyncSession) -> Tasks:
    return await add_tasks(account_db)


def _reviewer_view_cell() -> ColumnElement[bool]:
    return and_(
        AdminRolePermission.role_type == "task",
        AdminRolePermission.role_key == "reviewer",
        AdminRolePermission.permission_key == VIEW,
    )


async def test_a_task_cell_turned_off_refuses_the_next_call(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 任務層的格關掉後下一次操作被拒."""
    reviewer = await sign_in_member(client, account_db, "reviewer@example.com", tasks.t, "reviewer")
    assert_granted(await get(reviewer, task_path(VIEW, tasks.t)))

    async with matrix_db.begin() as conn:
        await conn.execute(
            update(AdminRolePermission).where(_reviewer_view_cell()).values(allowed=False)
        )

    assert_status(await get(reviewer, task_path(VIEW, tasks.t)), 403, "PERMISSION_DENIED")


async def test_a_task_scoped_key_outside_the_whitelist_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    body = assert_status(
        await get(leader, unknown_task_key_path(tasks.t)), 403, "PERMISSION_DENIED"
    )

    assert_no_answer(body, tasks.t)


async def test_a_missing_task_cell_refuses_only_that_role(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    reviewer = await sign_in_member(client, account_db, "reviewer@example.com", tasks.t, "reviewer")
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )
    async with matrix_db.begin() as conn:
        await conn.execute(delete(AdminRolePermission).where(_reviewer_view_cell()))

    assert_status(await get(reviewer, task_path(VIEW, tasks.t)), 403, "PERMISSION_DENIED")
    assert_granted(await get(leader, task_path(VIEW, tasks.t)))


async def test_a_missing_matrix_version_refuses_a_task_scoped_operation(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )
    async with matrix_db.begin() as conn:
        await conn.execute(delete(AdminRolePermissionVersion))

    assert_status(await get(leader, task_path(VIEW, tasks.t)), 403, "PERMISSION_DENIED")
