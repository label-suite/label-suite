"""Who sees which tasks in ``GET /api/v1/tasks`` (spec task-list "列表的範圍只由登入者的身分與
有效成員資格決定"; system-design §關鍵情境).

Only the caller's system role and effective memberships decide the scope: a platform member
sees the open tasks they hold an ``active`` role in, a system administrator every open
task. Undeclared query parameters are ignored. Real login, real matrix, real
``TaskRoleReader``; tasks written with the factories.
"""

import json

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.tasks import add_task
from tests.support.task_list import Role, add_creator, item_ids, list_tasks, sign_in

pytestmark = pytest.mark.integration


async def test_a_platform_member_sees_only_the_tasks_they_take_part_in(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S01] Only T1 and T2 come back; T3 and T4 are not named anywhere."""
    creator = await add_creator(account_db)
    t1, t2, t3, t4 = [
        await add_task(account_db, created_by=creator, name=f"Scope {n}") for n in range(1, 5)
    ]
    member = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(t1.id, "annotator"),
        Role(t2.id, "reviewer"),
    )

    response = await list_tasks(member)

    assert set(item_ids(response)) == {t1.id, t2.id}
    assert response.json()["data"]["total"] == 2
    serialized = json.dumps(response.json())
    for hidden in (t3, t4):
        assert str(hidden.id) not in serialized
        assert hidden.name not in serialized


async def test_a_system_administrator_sees_every_open_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S02] T1 to T3 come back and the archived T4 does not."""
    creator = await add_creator(account_db)
    open_tasks = [await add_task(account_db, created_by=creator) for _ in range(3)]
    await add_task(account_db, created_by=creator, archived_by=creator)
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    response = await list_tasks(admin)

    assert set(item_ids(response)) == {task.id for task in open_tasks}
    assert response.json()["data"]["total"] == 3


async def test_scope_parameters_in_the_query_are_ignored(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S07] (API half) ``userId`` and ``scope`` neither widen the scope nor fail."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    t2 = await add_task(account_db, created_by=creator)
    await add_task(account_db, created_by=creator)
    member = await sign_in(
        client, account_db, "a@example.com", Role(t1.id, "annotator"), Role(t2.id, "reviewer")
    )

    response = await list_tasks(member, userId=str(creator), scope="all")

    assert set(item_ids(response)) == {t1.id, t2.id}


async def test_removed_and_disabled_memberships_drop_the_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S45] A removed role in T1 and a disabled one in T2 leave an empty list."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    t2 = await add_task(account_db, created_by=creator)
    member = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(t1.id, "annotator", "removed"),
        Role(t2.id, "annotator", "disabled"),
    )

    response = await list_tasks(member)

    assert item_ids(response) == []
    assert response.json()["data"]["total"] == 0


async def test_an_invited_membership_does_not_show_the_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_creator(account_db)
    task = await add_task(account_db, created_by=creator)
    member = await sign_in(
        client, account_db, "a@example.com", Role(task.id, "annotator", "invited")
    )

    assert item_ids(await list_tasks(member)) == []


async def test_an_archived_task_shows_for_nobody(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S63] Neither its project leader nor a system administrator lists T1."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, archived_by=creator)
    kept = await add_task(account_db, created_by=creator)
    leader = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(t1.id, "project_leader"),
        Role(kept.id, "project_leader"),
    )
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    assert item_ids(await list_tasks(leader)) == [kept.id]
    assert item_ids(await list_tasks(admin)) == [kept.id]
