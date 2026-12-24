"""Sorting and paging of ``GET /api/v1/tasks`` (spec task-list "依更新時間由新到舊分頁";
api-contract §分頁與 A3).

The newest update comes first; tasks alike are ordered by what is seen in them and only then by
``id``, so paging neither repeats nor skips a task (``test_task_list_sorting.py`` has the other
orders). The page is the shared
``PaginatedResponse``; an offset past the end is an empty ``200`` page. Runs on SQLite and
on PostgreSQL.
"""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.task_list import Role, add_creator, item, item_ids, list_tasks, sign_in

pytestmark = pytest.mark.integration

DAY = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)


async def _admin_with(db: AsyncSession, client: httpx.AsyncClient, count: int) -> Browser:
    creator = await add_creator(db)
    for n in range(count):
        await add_task(db, created_by=creator, name=f"Page {n}")
    return await sign_in(client, db, "admin@example.com", system_role="super_admin")


async def test_the_newest_update_comes_first_and_then_what_is_seen(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S16] (ordering half) Newest first; equal times by name, no repeat across pages."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, updated_at=DAY)
    t2 = await add_task(account_db, created_by=creator, updated_at=DAY + timedelta(days=8))
    t3 = await add_task(account_db, created_by=creator, updated_at=DAY + timedelta(days=4))
    tied = {
        name: (
            await add_task(
                account_db, created_by=creator, name=name, updated_at=DAY - timedelta(days=1)
            )
        ).id
        for name in ("陳", "beta", "丁", "2026", "Alpha")
    }
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    first = await list_tasks(admin, limit=4)
    second = await list_tasks(admin, limit=4, offset=4)

    by_name = [tied[name] for name in ("2026", "Alpha", "beta", "丁", "陳")]
    assert item_ids(first) + item_ids(second) == [t2.id, t3.id, t1.id, *by_name]
    assert item(first, t2.id)["updatedAt"] == "2026-12-09T08:00:00.000Z"


async def test_the_page_envelope_has_its_seven_fields(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 分頁外層的欄位."""
    creator = await add_creator(account_db)
    tasks = [await add_task(account_db, created_by=creator) for _ in range(45)]
    member = await sign_in(
        client,
        account_db,
        "a@example.com",
        *(Role(task.id, "annotator") for task in tasks),
    )

    response = await list_tasks(member, limit=20, offset=20)

    data = response.json()["data"]
    assert len(data["items"]) == 20
    assert {k: v for k, v in data.items() if k != "items"} == {
        "total": 45,
        "limit": 20,
        "offset": 20,
        "hasMore": True,
        "totalPages": 3,
        "nextOffset": 40,
    }


async def test_an_offset_past_the_end_is_an_empty_page(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 偏移量超出時回空頁."""
    admin = await _admin_with(account_db, client, 5)

    response = await list_tasks(admin, limit=20, offset=40)

    assert response.status_code == 200
    data = response.json()["data"]
    assert (data["items"], data["total"], data["hasMore"], data["nextOffset"]) == (
        [],
        5,
        False,
        None,
    )


@pytest.mark.parametrize(
    ("params", "field"),
    [({"limit": 101}, "limit"), ({"limit": 0}, "limit"), ({"offset": -1}, "offset")],
)
async def test_a_page_size_or_offset_out_of_range_is_rejected(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    params: dict[str, int],
    field: str,
) -> None:
    """Scenario: 每頁筆數超出範圍被拒絕."""
    member = await sign_in(client, account_db, "a@example.com")

    body = assert_error(await list_tasks(member, **params), 422, "VALIDATION_FAILED")

    assert [(e["location"], e["field"]) for e in body["errors"]] == [("query", field)]


async def test_the_largest_page_reads_a_hundred_tasks(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_creator(account_db)
    tasks = [await add_task(account_db, created_by=creator) for _ in range(101)]
    member = await sign_in(
        client,
        account_db,
        "a@example.com",
        *(Role(task.id, "reviewer") for task in tasks),
    )

    response = await list_tasks(member, limit=100)

    assert len(item_ids(response)) == 100
    assert all(row["canViewDetail"] for row in response.json()["data"]["items"])
    assert uuid.UUID(response.json()["data"]["items"][0]["id"]) in {t.id for t in tasks}
