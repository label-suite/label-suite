"""What the order of the task list must not tell (spec task-list "依更新時間由新到舊分頁",
"看不到的任務不影響排序與總數" and "標記員換排序也拿不到答案"; Hard Rule 6).

A task the caller may not see changes neither the order nor the total, whatever it is called and
whenever it changed; and neither do the answers and the test set of one that is seen.
"""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.tasks import add_membership, add_task
from tests.support.bound_dataset import bind_dataset
from tests.support.browser import Browser
from tests.support.leak_scan import (
    forbidden_statement,
    found_in,
    marked_file,
    said,
    secrets_of,
    sent_statements,
)
from tests.support.task_list import Role, add_creator, item_ids, list_tasks, sign_in, user_id_of

pytestmark = pytest.mark.integration

DAY = datetime(2026, 12, 10, 8, 0, tzinfo=UTC)
SORTS = ("task_name.asc", "task_name.desc", "updated_at.asc", "updated_at.desc")
EMAIL = "a@example.com"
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


async def _every_order(member: Browser) -> dict[str, httpx.Response]:
    return {sort: await list_tasks(member, sort=sort, limit=2) for sort in SORTS}


async def test_tasks_that_are_not_seen_change_neither_the_order_nor_the_total(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 看不到的任務不影響排序與總數: not taken part in, archived, no longer active."""
    creator = await add_creator(account_db)
    own = [
        await add_task(
            account_db, created_by=creator, name=name, updated_at=DAY + timedelta(days=d)
        )
        for d, name in ((0, "beta"), (2, "delta"), (4, "zeta"))
    ]
    member = await sign_in(client, account_db, EMAIL, *(Role(task.id, "annotator") for task in own))
    before = await _every_order(member)
    me = await user_id_of(account_db, EMAIL)

    hidden = []
    for day, name in ((-1, "alpha"), (1, "beta"), (3, "gamma"), (5, "zz")):
        at = DAY + timedelta(days=day)
        others = await add_task(
            account_db, created_by=creator, name=f"{name} CANARY-other", updated_at=at
        )
        archived = await add_task(
            account_db,
            created_by=creator,
            name=f"{name} CANARY-archived",
            updated_at=at,
            archived_by=creator,
        )
        left = await add_task(
            account_db, created_by=creator, name=f"{name} CANARY-left", updated_at=at
        )
        await add_membership(account_db, task_id=archived.id, user_id=me)
        await add_membership(account_db, task_id=left.id, user_id=me, membership_status="disabled")
        hidden += [others, archived, left]
    after = await _every_order(member)

    for sort in SORTS:
        assert after[sort].json()["data"] == before[sort].json()["data"]
        assert after[sort].json()["data"]["total"] == 3
        assert "CANARY-" not in after[sort].text
        assert not [task.id for task in hidden if str(task.id) in after[sort].text]


async def test_no_order_tells_an_annotator_about_the_answers(
    client: httpx.AsyncClient, account_db: AsyncSession, app: FastAPI
) -> None:
    """Scenario: 標記員換排序也拿不到答案.

    Three tasks look the same. Which of them have answers changes, and the order does not.
    """
    creator = await add_creator(account_db)
    tasks = [
        await add_task(account_db, created_by=creator, status="dry_run_in_progress", updated_at=DAY)
        for _ in range(3)
    ]
    member = await sign_in(
        client, account_db, EMAIL, *(Role(task.id, "annotator") for task in tasks)
    )
    orders = []

    for without in ((), (1, 2, 3, 4, 5), (2, 4)):
        for number, task in enumerate(tasks):
            missing = without if number % 2 == 0 else ()
            await bind_dataset(account_db, task.id, files=[marked_file(5, missing)])
        secrets = await secrets_of(account_db)
        with sent_statements(app.state.engine.sync_engine) as statements:
            answers = [await list_tasks(member, sort=sort) for sort in SORTS]

        assert not [each for each in statements if forbidden_statement(each)]
        for response in answers:
            assert found_in(said(response), secrets) == []
            assert {frozenset(row) for row in response.json()["data"]["items"]} == {
                frozenset(ROW_KEYS)
            }
        orders.append([item_ids(response) for response in answers])

    assert orders[0] == [sorted(task.id for task in tasks)] * len(SORTS)
    assert orders[1] == orders[2] == orders[0]
