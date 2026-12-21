"""The reviewer's three dataset keys are closed by the PRD ceiling on the real app.

No production endpoint declares ``dataset.stats.view``, ``dataset.quality.view`` or
``dataset.ingestion.view`` yet, so the task-scoped probe routes reach ``require_permission``
for them (sidebar-task-role-disable clarification D1). Step 3 intersects the stored cell
with ``PermissionSpec.ceiling``, so a reviewer is refused whatever the matrix stores, and
the batch report treats the reviewer's cell as no. Members are written to the test
database and read by the real ``TaskRoleReader``; the matrix is changed through
``matrix_db`` and restored afterwards. Covers spec ``permission-authorization``
"審核員讀不到資料集分析的三個鍵，不論矩陣存的值" and "批次回報也把審核員的資料集三格當成否".
"""

import json
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.admin.models import AdminRolePermission
from tests.authz_probe import task_cells_path, task_path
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

DATASET_KEYS = ("dataset.stats.view", "dataset.quality.view", "dataset.ingestion.view")


@pytest.fixture
async def tasks(account_db: AsyncSession) -> Tasks:
    return await add_tasks(account_db)


async def _store_on(engine: AsyncEngine, role: str, *keys: str) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            update(AdminRolePermission)
            .where(
                AdminRolePermission.role_type == "task",
                AdminRolePermission.role_key == role,
                AdminRolePermission.permission_key.in_(keys),
            )
            .values(allowed=True)
        )


def _outcome(response: httpx.Response) -> tuple[int, str, str]:
    body: dict[str, Any] = response.json()
    return response.status_code, body["code"], body["message"]


async def test_a_reviewer_cannot_read_the_dataset_keys_whatever_the_matrix_stores(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 審核員讀不到資料集分析的三個鍵，不論矩陣存的值."""
    t = tasks.t
    reviewer = await sign_in_member(client, account_db, "reviewer@example.com", t, "reviewer")
    leader = await sign_in_member(client, account_db, "leader@example.com", t, "project_leader")

    before = [await get(reviewer, task_path(key, t)) for key in DATASET_KEYS]
    await _store_on(matrix_db, "reviewer", *DATASET_KEYS)
    after = [await get(reviewer, task_path(key, t)) for key in DATASET_KEYS]

    for response in (*before, *after):
        assert_no_answer(assert_status(response, 403, "PERMISSION_DENIED"), t)
    assert [_outcome(r) for r in after] == [_outcome(r) for r in before]
    for key in DATASET_KEYS:
        assert_granted(await get(leader, task_path(key, t)))


async def test_the_batch_report_treats_the_reviewer_dataset_cell_as_no(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 批次回報也把審核員的資料集三格當成否."""
    t = tasks.t
    reviewer = await sign_in_member(client, account_db, "reviewer@example.com", t, "reviewer")
    await _store_on(matrix_db, "reviewer", "dataset.stats.view")

    response = await get(reviewer, task_cells_path("dataset.stats.view", [t]))

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["data"] == {"allowed": [False]}
    serialized = json.dumps(body)
    for word in ("reviewer", "dataset.stats.view", "version", "reason", "role"):
        assert word not in serialized
