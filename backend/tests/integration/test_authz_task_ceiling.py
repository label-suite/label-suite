"""The PRD ceiling on the real app (task-layer-authz design D2; clarification Q1, Q2).

Step 3 intersects the stored cell with ``PermissionSpec.ceiling``: a cell outside the
ceiling stays off even after the matrix stores it as on, and the refusal is the same
response as a closed cell. Members are written to the test database and read by the real
``TaskRoleReader``; the matrix is the migrated one, changed through ``matrix_db`` and
restored afterwards. Covers spec ``permission-authorization`` "存檔被改壞時授權仍把上限外的
格當關", "聯集不因上限外的格而放行" and "專案負責人的以審核員身分審核打開就生效", and the
reviewer's three dataset keys, which are outside the ceiling too.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from tests.authz_probe import answer_path, task_path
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

REVIEWER_DATASET_KEYS = ("dataset.stats.view", "dataset.quality.view", "dataset.ingestion.view")


@pytest.fixture
async def tasks(account_db: AsyncSession) -> Tasks:
    return await add_tasks(account_db)


async def _store(engine: AsyncEngine, role: str, key: str, allowed: bool) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            update(AdminRolePermission)
            .where(
                AdminRolePermission.role_type == "task",
                AdminRolePermission.role_key == role,
                AdminRolePermission.permission_key == key,
            )
            .values(allowed=allowed)
        )


def _outcome(body: dict[str, Any], response: httpx.Response) -> tuple[int, str, str]:
    return response.status_code, body["code"], body["message"]


async def test_an_outside_cell_stored_as_on_is_still_closed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 存檔被改壞時授權仍把上限外的格當關."""
    t = tasks.t
    annotator = await sign_in_member(client, account_db, "annotator@example.com", t, "annotator")
    initial = await get(annotator, task_path("task.detail.view", t))
    first = assert_status(initial, 403, "PERMISSION_DENIED")

    await _store(matrix_db, "annotator", "task.detail.view", True)
    again = await get(annotator, task_path("task.detail.view", t))
    answers = await get(annotator, answer_path(t))

    for response in (again, answers):
        body = assert_status(response, 403, "PERMISSION_DENIED")
        assert _outcome(body, response) == _outcome(first, initial)
    for body in (first, again.json(), answers.json()):
        assert_no_answer(body, t)
    assert_granted(await get(annotator, task_path("annotation.annotate", t)))


async def test_the_union_does_not_pass_on_an_outside_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 聯集不因上限外的格而放行."""
    await _store(matrix_db, "annotator", "task.detail.edit", True)
    both = await sign_in_member(
        client, account_db, "both@example.com", tasks.t, "reviewer", "annotator"
    )

    response = await get(both, task_path("task.detail.edit", tasks.t))

    assert_status(response, 403, "PERMISSION_DENIED")


async def test_the_leader_reviewing_as_reviewer_works_once_turned_on(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 專案負責人的以審核員身分審核打開就生效."""
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )
    review = task_path("annotation.review", tasks.t)

    assert_status(await get(leader, review), 403, "PERMISSION_DENIED")
    await _store(matrix_db, "project_leader", "annotation.review", True)

    assert_granted(await get(leader, review))


@pytest.mark.parametrize("key", REVIEWER_DATASET_KEYS)
async def test_a_reviewer_dataset_cell_stored_as_on_is_still_closed(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    tasks: Tasks,
    key: str,
) -> None:
    """The reviewer's dataset cells are outside the ceiling; the leader's are inside it."""
    t = tasks.t
    reviewer = await sign_in_member(client, account_db, "reviewer@example.com", t, "reviewer")
    leader = await sign_in_member(client, account_db, "leader@example.com", t, "project_leader")

    await _store(matrix_db, "reviewer", key, True)
    response = await get(reviewer, task_path(key, t))

    assert_no_answer(assert_status(response, 403, "PERMISSION_DENIED"), t)
    assert_granted(await get(leader, task_path(key, t)))
