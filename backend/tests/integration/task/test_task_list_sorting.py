"""The order of ``GET /api/v1/tasks`` (spec task-list "依更新時間由新到舊分頁";
task-list-controls D1, D2).

The whole result is ordered before the page is cut out of it. What decides between tasks alike is
tested case by case in ``tests/unit/task/test_listing_order.py``; here is what needs the database:
the names, the pages, and who can delete a draft. Runs on SQLite and on PostgreSQL.
"""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import MembershipStatus
from tests.factories.tasks import add_task
from tests.support.browser import Browser
from tests.support.leak_scan import sent_statements
from tests.support.task_list import Role, add_creator, item, item_ids, list_tasks, sign_in

pytestmark = pytest.mark.integration

DAY = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
SORTS = ("task_name.asc", "task_name.desc", "updated_at.asc", "updated_at.desc")


async def _named(db: AsyncSession, *names: str) -> dict[str, uuid.UUID]:
    creator = await add_creator(db)
    return {
        name: (await add_task(db, created_by=creator, name=name, updated_at=DAY)).id
        for name in names
    }


async def _admin(client: httpx.AsyncClient, db: AsyncSession) -> Browser:
    return await sign_in(client, db, "admin@example.com", system_role="super_admin")


def _names(response: httpx.Response) -> list[str]:
    assert response.status_code == 200, response.text
    return [row["name"] for row in response.json()["data"]["items"]]


@pytest.mark.parametrize("locale", ["zh-TW", "en"])
async def test_names_are_ordered_by_digits_letters_and_strokes(
    client: httpx.AsyncClient, account_db: AsyncSession, locale: str
) -> None:
    """[03-01-S89] 任務名稱依數字、英文、筆劃排序, in both languages alike."""
    await _named(account_db, "陳", "beta", "丁", "2026", "林", "Alpha", "王")
    admin = await _admin(client, account_db)
    ordered = ["2026", "Alpha", "beta", "丁", "王", "林", "陳"]

    up = await list_tasks(admin, locale=locale, sort="task_name.asc")
    down = await list_tasks(admin, locale=locale, sort="task_name.desc")

    assert _names(up) == ordered
    assert _names(down) == ordered[::-1]


async def test_the_update_is_ordered_by_its_full_time_in_both_directions(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_creator(account_db)
    for name, minutes in (("noon", 5), ("morning", 1), ("evening", 9)):
        at = DAY + timedelta(minutes=minutes)
        await add_task(account_db, created_by=creator, name=name, updated_at=at)
    admin = await _admin(client, account_db)

    up = _names(await list_tasks(admin, sort="updated_at.asc"))
    down = _names(await list_tasks(admin, sort="updated_at.desc"))

    assert up == ["morning", "noon", "evening"]
    assert down == ["evening", "noon", "morning"]


async def test_tasks_that_look_the_same_are_on_one_page_each(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S90] 同名的任務換頁不重複也不漏掉."""
    creator = await add_creator(account_db)
    tasks = {(await add_task(account_db, created_by=creator, updated_at=DAY)).id for _ in range(25)}
    admin = await _admin(client, account_db)

    first = item_ids(await list_tasks(admin, sort="task_name.asc", limit=20))
    second = item_ids(await list_tasks(admin, sort="task_name.asc", limit=20, offset=20))

    assert (len(first), len(second)) == (20, 5)
    assert {*first, *second} == tasks


@pytest.mark.parametrize("sort", SORTS)
@pytest.mark.parametrize("status", ["active", "disabled"])
async def test_a_draft_the_caller_can_delete_comes_first(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str, status: MembershipStatus
) -> None:
    """Scenario: 排序值相同時依看得到的內容, the button; a leader who was disabled has none.

    The caller leads the draft with the larger identifier, then the one with the smaller.
    """
    creator = await add_creator(account_db)
    for email, larger_is_led in (("a@example.com", True), ("b@example.com", False)):
        drafts = [
            (await add_task(account_db, created_by=creator, updated_at=DAY)).id for _ in range(2)
        ]
        led, other = sorted(drafts, reverse=larger_is_led)
        member = await sign_in(
            client,
            account_db,
            email,
            Role(led, "project_leader", status),
            Role(led, "annotator"),
            Role(other, "annotator"),
        )

        response = await list_tasks(member, sort=sort)

        leads = status == "active"
        assert item(response, led)["canDelete"] is leads
        assert item_ids(response) == ([led, other] if leads else sorted(drafts))


async def test_the_order_goes_with_the_keyword_and_the_filters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_creator(account_db)
    wanted = {"outputs": ["single_label"], "status": "dry_run_in_progress"}
    await add_task(account_db, created_by=creator, name="Round 陳", **wanted)
    await add_task(account_db, created_by=creator, name="round 2", **wanted)
    await add_task(account_db, created_by=creator, name="Round 丁", **wanted)
    await add_task(account_db, created_by=creator, name="Other", **wanted)
    await add_task(account_db, created_by=creator, name="Round draft", outputs=["single_label"])
    await add_task(
        account_db, created_by=creator, name="Round text", outputs=["free_text"], status="completed"
    )
    admin = await _admin(client, account_db)

    response = await list_tasks(
        admin,
        keyword="round",
        outputType="single_label",
        annotationStage="dry_run",
        status="dry_run_in_progress",
        sort="task_name.desc",
        limit=2,
    )

    assert _names(response) == ["Round 陳", "Round 丁"]
    assert response.json()["data"]["total"] == 3


@pytest.mark.parametrize("sort", SORTS)
async def test_an_offset_past_the_end_keeps_the_total(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    await _named(account_db, "a", "b", "c")
    admin = await _admin(client, account_db)

    response = await list_tasks(admin, sort=sort, offset=3)

    assert (item_ids(response), response.json()["data"]["total"]) == ([], 3)


async def test_the_list_is_read_once_whatever_the_page(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    creator = await add_creator(account_db)
    tasks = [await add_task(account_db, created_by=creator) for _ in range(100)]
    member = await sign_in(
        client, account_db, "a@example.com", *(Role(task.id, "annotator") for task in tasks)
    )
    sent: list[int] = []

    for page in ({"limit": 20}, {"limit": 20, "offset": 40}, {"limit": 100}):
        with sent_statements(app.state.engine.sync_engine) as statements:
            assert item_ids(await list_tasks(member, **page))
        listed = [each for each in statements if " FROM task JOIN task_config_version" in each]
        assert len(listed) == 1
        sent.append(len(statements))

    assert len(set(sent)) == 1
