"""Task-scoped authorization on the real app (authz-steps-3-4 design D7-D9; task-layer-authz D8).

Tasks and memberships are written to the test database with ``tests/factories/tasks.py``;
the login, ``require_permission``, the ``TaskRoleReader`` that ``create_app`` wires and the
matrix on the test database are all real. Covers spec ``permission-authorization`` steps
2b and 4 for task-scoped operations, answer isolation included. Tests that change the
matrix use ``matrix_db``; ``account_db`` empties the task and account tables around each
test.
"""

from collections.abc import Iterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from tests.authz_probe import (
    EDIT_HIDDEN_CONDITION,
    PASSING_CONDITIONS,
    REFUSING_CONDITIONS,
    acting_path,
    answer_path,
    conditions_path,
    edit_hidden_path,
    passing_path,
    task_path,
)
from tests.support.task_authz import (
    Tasks,
    add_tasks,
    assert_granted,
    assert_no_answer,
    assert_status,
    get,
    not_found_message,
    sign_in_member,
)

pytestmark = pytest.mark.integration


@pytest.fixture
async def tasks(account_db: AsyncSession) -> Tasks:
    return await add_tasks(account_db)


@pytest.fixture(autouse=True)
def clear_condition_calls() -> Iterator[None]:
    doubles = (*REFUSING_CONDITIONS.values(), *PASSING_CONDITIONS, EDIT_HIDDEN_CONDITION)
    for double in doubles:
        double.calls.clear()
    yield


# --- step 2b: the task membership ------------------------------------------------------


async def test_a_caller_without_membership_gets_not_found_rather_than_forbidden(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    outsider = await sign_in_member(client, account_db, "outsider@example.com", None)

    assert_status(await get(outsider, task_path("task.detail.edit", tasks.t)), 404, "NOT_FOUND")


async def test_inactive_and_absent_memberships_get_the_plain_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    """Scenario: 失效的成員身分被拒絕."""
    callers = [
        await sign_in_member(
            client, account_db, f"{status}@example.com", tasks.t, "reviewer", status=status
        )
        for status in ("disabled", "invited", "removed")
    ]
    callers.append(await sign_in_member(client, account_db, "never@example.com", None))

    for caller in callers:
        body = assert_status(
            await get(caller, task_path("task.detail.view", tasks.t)), 404, "NOT_FOUND"
        )
        assert body["message"] == await not_found_message(caller)


async def test_an_archived_tasks_active_leader_gets_the_plain_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    """Scenario: 已封存任務的成員一律當成找不到."""
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.archived, "project_leader"
    )

    response = await get(leader, task_path("task.detail.view", tasks.archived))

    body = assert_status(response, 404, "NOT_FOUND")
    assert body["message"] == await not_found_message(leader)
    assert str(tasks.archived) not in response.text


async def test_a_system_admin_holds_no_task_role_by_default(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    """Scenario: 系統管理員沒有任務角色時拿不到任務層的鍵."""
    admin = await sign_in_member(
        client, account_db, "admin@example.com", None, system_role="super_admin"
    )

    assert_status(await get(admin, task_path("task.detail.view", tasks.t)), 404, "NOT_FOUND")


async def test_switching_to_another_task_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    """Scenario: 換成另一個任務被拒絕."""
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    assert_granted(await get(leader, task_path("task.detail.view", tasks.t)))
    assert_status(await get(leader, task_path("task.detail.view", tasks.u)), 404, "NOT_FOUND")


async def test_a_malformed_task_id_is_not_found_rather_than_a_validation_error(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    """Scenario: 任務識別碼格式不對時當成找不到."""
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    assert_status(await get(leader, task_path("task.detail.view", "not-a-uuid")), 404, "NOT_FOUND")


async def test_a_task_scoped_operation_without_a_reader_is_an_internal_error(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )
    del app.state.task_membership_reader

    assert_status(await get(leader, task_path("task.detail.view", tasks.t)), 500, "INTERNAL_ERROR")


# --- step 3 for task roles: union and acting role --------------------------------------


async def test_a_task_page_takes_the_union_of_active_roles(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    both = await sign_in_member(
        client, account_db, "both@example.com", tasks.t, "reviewer", "annotator"
    )

    assert_granted(await get(both, task_path("task.detail.view", tasks.t)))
    assert_status(await get(both, task_path("task.detail.edit", tasks.t)), 403, "PERMISSION_DENIED")


async def test_a_cell_that_is_off_stops_before_any_condition_runs(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    reviewer = await sign_in_member(client, account_db, "reviewer@example.com", tasks.t, "reviewer")

    assert_status(await get(reviewer, edit_hidden_path(tasks.t)), 403, "PERMISSION_DENIED")
    assert EDIT_HIDDEN_CONDITION.calls == []


async def test_a_workspace_follows_only_the_acting_role(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    caller = await sign_in_member(
        client, account_db, "dual@example.com", tasks.t, "project_leader", "reviewer"
    )

    assert_status(
        await get(caller, acting_path("task.detail.edit", tasks.t, "reviewer")),
        403,
        "PERMISSION_DENIED",
    )
    assert_granted(await get(caller, acting_path("annotation.review", tasks.t, "reviewer")))


async def test_the_acting_role_is_stricter_than_the_union(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    caller = await sign_in_member(
        client, account_db, "dual@example.com", tasks.t, "project_leader", "reviewer"
    )

    assert_granted(await get(caller, task_path("task.detail.edit", tasks.t)))
    assert_status(
        await get(caller, acting_path("task.detail.edit", tasks.t, "reviewer")),
        403,
        "PERMISSION_DENIED",
    )


@pytest.mark.parametrize("role", ["annotator", "owner"])
async def test_a_path_role_cannot_create_an_identity(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks, role: str
) -> None:
    reviewer = await sign_in_member(client, account_db, "reviewer@example.com", tasks.t, "reviewer")

    response = await get(reviewer, acting_path("annotation.annotate", tasks.t, role))

    assert_status(response, 404, "NOT_FOUND")


async def test_a_platform_key_on_a_task_operation_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    assert_status(await get(leader, task_path("task.create", tasks.t)), 403, "PERMISSION_DENIED")


async def test_a_pending_task_key_is_refused_although_the_leader_cell_is_on(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    assert_status(await get(leader, task_path("task.delete", tasks.t)), 403, "PERMISSION_DENIED")


# --- step 4: the declared conditions ---------------------------------------------------


async def test_authorization_has_to_pass_the_resource_condition(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    response = await get(leader, conditions_path("task_ownership", tasks.t))

    assert_status(response, 404, "NOT_FOUND")
    assert len(REFUSING_CONDITIONS["task_ownership"].calls) == 1


async def test_each_failing_condition_kind_refuses_although_the_cell_is_on(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    outcomes = {
        kind: (r.status_code, r.json()["code"])
        for kind in REFUSING_CONDITIONS
        for r in [await get(leader, conditions_path(kind, tasks.t))]
    }

    assert outcomes == {
        "task_ownership": (404, "NOT_FOUND"),
        "task_state": (409, "PROBE_TASK_STATE_CONFLICT"),
        "assignment": (404, "NOT_FOUND"),
        "reviewer_identity": (404, "NOT_FOUND"),
        "dataset_visibility": (404, "NOT_FOUND"),
        "acting_role": (404, "NOT_FOUND"),
    }


async def test_an_operation_passes_only_when_every_condition_passes(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    assert_granted(await get(leader, passing_path(tasks.t)))
    assert [len(condition.calls) for condition in PASSING_CONDITIONS] == [1, 1]


# --- answer isolation (Hard Rule 6) ----------------------------------------------------


async def test_ground_truth_is_closed_to_every_role(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    async with matrix_db.begin() as conn:
        await conn.execute(
            update(AdminRolePermission)
            .where(
                AdminRolePermission.role_type == "task",
                AdminRolePermission.role_key == "annotator",
                AdminRolePermission.permission_key == "task.detail.view",
            )
            .values(allowed=True)
        )
    t = tasks.t
    callers = [
        await sign_in_member(
            client, account_db, "admin@example.com", t, "project_leader",
            system_role="super_admin",
        ),
        await sign_in_member(client, account_db, "leader@example.com", t, "project_leader"),
        await sign_in_member(client, account_db, "reviewer@example.com", t, "reviewer"),
        await sign_in_member(client, account_db, "annotator@example.com", t, "annotator"),
    ]  # fmt: skip

    for caller in callers:
        assert_granted(await get(caller, task_path("task.detail.view", t)))
        body = assert_status(await get(caller, answer_path(t)), 404, "NOT_FOUND")
        assert body["message"] == await not_found_message(caller)
        assert_no_answer(body, t)


async def test_an_annotator_whose_cell_is_off_is_refused_before_ground_truth(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    async with matrix_db.connect() as conn:
        cell = await conn.scalar(
            select(AdminRolePermission.allowed).where(
                AdminRolePermission.role_type == "task",
                AdminRolePermission.role_key == "annotator",
                AdminRolePermission.permission_key == "task.detail.view",
            )
        )
    assert cell is False
    annotator = await sign_in_member(
        client, account_db, "annotator@example.com", tasks.t, "annotator"
    )

    # 403, not the barrier's 404: see unit test_the_barrier_is_not_reached_when_the_cell_is_off
    body = assert_status(await get(annotator, answer_path(tasks.t)), 403, "PERMISSION_DENIED")

    assert_no_answer(body, tasks.t)
