"""What one row of ``GET /api/v1/tasks`` carries (spec task-list "列表回應只含允許的欄位且碰不到
標準答案"; api-contract §listTasks; Hard Rule 6).

Each row is an explicit allowlist of eight fields, the same for every role; the page is the
seven-field ``PaginatedResponse``. Nothing about members, the creator, archiving, the
configuration beyond its output types, or any answer is returned.
"""

import json
import re

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.tasks import add_task
from tests.support.task_authz import ANSWER_WORDS
from tests.support.task_list import Role, add_creator, item, item_ids, list_tasks, sign_in

pytestmark = pytest.mark.integration

ROW_KEYS = {
    "id",
    "name",
    "outputTypes",
    "annotationStage",
    "status",
    "updatedAt",
    "canDelete",
    "canViewDetail",
}
PAGE_KEYS = {"items", "total", "limit", "offset", "hasMore", "totalPages", "nextOffset"}
FORBIDDEN_WORDS = (*ANSWER_WORDS, "goldLabel", "config", "members", "createdBy", "archivedAt")
UTC_MILLIS = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z")


async def test_each_row_has_exactly_eight_fields(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 列表的每一列恰好八個欄位."""
    creator = await add_creator(account_db)
    t1 = await add_task(
        account_db,
        created_by=creator,
        name="情緒分類 2026 秋",
        outputs=["single_label", "free_text"],
    )
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))

    response = await list_tasks(leader)

    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    assert "Accept-Language" in response.headers["vary"]
    data = response.json()["data"]
    assert set(data) == PAGE_KEYS
    row = item(response, t1.id)
    assert UTC_MILLIS.fullmatch(row.pop("updatedAt"))
    assert row == {
        "id": str(t1.id),
        "name": "情緒分類 2026 秋",
        "outputTypes": ["single_label", "free_text"],
        "annotationStage": None,
        "status": "draft",
        "canDelete": True,
        "canViewDetail": True,
    }


async def test_an_annotator_sees_no_answer_or_task_internals(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S68] (API half) The annotator's row has the eight fields and no answer."""
    creator = await add_creator(account_db)
    t1 = await add_task(
        account_db,
        created_by=creator,
        config={
            "input_type": "single",
            "outputs": ["single_label"],
            "answer": "positive",
            "groundTruth": {"item-1": "positive"},
            "isTestItem": True,
            "goldLabel": "positive",
        },
    )
    annotator = await sign_in(client, account_db, "b@example.com", Role(t1.id, "annotator"))

    response = await list_tasks(annotator)

    row = item(response, t1.id)
    assert set(row) == ROW_KEYS
    assert (row["canDelete"], row["canViewDetail"]) == (False, False)
    serialized = json.dumps(response.json())
    for word in FORBIDDEN_WORDS:
        assert word not in serialized
    assert "positive" not in serialized


async def test_an_administrator_and_a_member_get_the_same_row_keys(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 系統管理員與平台成員的欄位集合相同."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    member = await sign_in(client, account_db, "a@example.com", Role(t1.id, "reviewer"))
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    member_row = item(await list_tasks(member), t1.id)
    admin_row = item(await list_tasks(admin), t1.id)

    assert set(member_row) == set(admin_row) == ROW_KEYS


async def test_the_annotation_stage_follows_the_status(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_creator(account_db)
    stages = {
        "draft": None,
        "dry_run_in_progress": "dry_run",
        "waiting_iaa_confirmation": "dry_run",
        "official_run_in_progress": "official_run",
        "completed": "official_run",
    }
    tasks = {
        status: await add_task(account_db, created_by=creator, status=status) for status in stages
    }
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    response = await list_tasks(admin)

    assert len(item_ids(response)) == 5
    for status, task in tasks.items():
        row = item(response, task.id)
        assert (row["status"], row["annotationStage"]) == (status, stages[status])
