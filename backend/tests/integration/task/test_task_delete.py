"""Moving a draft task to the archive with ``DELETE /api/v1/tasks/{taskId}`` (spec task-list
"刪除把草稿任務移到封存"; design 決策 2; api-contract §deleteTask).

A system administrator, or an effective project leader of the task, archives a draft with
one conditional ``UPDATE``: the archive time and the archiving account are written, the
task data stays, and the task leaves every list. The delete cell is not read. A write
passes the CSRF check. Real login, real matrix and the real ``TaskRoleReader``.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.tasks import add_task
from tests.support.profile import assert_error
from tests.support.task_list import (
    Role,
    add_creator,
    delete_task,
    item,
    item_ids,
    list_tasks,
    set_task_cell,
    sign_in,
    stored_task,
    user_id_of,
)

pytestmark = pytest.mark.integration


async def test_a_project_leader_archives_a_draft_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S55] (API half) ``204`` with no body; archived by A; gone from both lists."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator, name="Draft to archive")
    kept = await add_task(account_db, created_by=creator)
    leader = await sign_in(
        client,
        account_db,
        "a@example.com",
        Role(t1.id, "project_leader"),
        Role(kept.id, "annotator"),
    )
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")

    response = await delete_task(leader, t1.id)

    assert response.status_code == 204, response.text
    assert response.content == b""
    stored = await stored_task(account_db, t1.id)
    assert stored.archived_by_user_id == await user_id_of(account_db, "a@example.com")
    assert stored.archived_at is not None
    assert (stored.name, stored.status) == ("Draft to archive", "draft")
    assert item_ids(await list_tasks(leader)) == [kept.id]
    assert item_ids(await list_tasks(admin)) == [kept.id]


async def test_an_administrator_archives_a_draft_task_he_has_no_role_in(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S42] (API half) ``204``; the other rows' ``canViewDetail`` stays as it was."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    t2 = await add_task(account_db, created_by=creator)
    admin = await sign_in(
        client,
        account_db,
        "admin@example.com",
        Role(t2.id, "reviewer"),
        system_role="super_admin",
    )
    before = item(await list_tasks(admin), t2.id)["canViewDetail"]

    response = await delete_task(admin, t1.id)

    assert response.status_code == 204, response.text
    stored = await stored_task(account_db, t1.id)
    assert stored.archived_by_user_id == await user_id_of(account_db, "admin@example.com")
    after = await list_tasks(admin)
    assert item_ids(after) == [t2.id]
    assert item(after, t2.id)["canViewDetail"] is before is True


async def test_an_administrator_archives_a_draft_from_the_second_page(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[03-01-S62] (API half) The draft on page two is archived and the total drops by one."""
    creator = await add_creator(account_db)
    tasks = [await add_task(account_db, created_by=creator) for _ in range(21)]
    admin = await sign_in(client, account_db, "admin@example.com", system_role="super_admin")
    second_page = item_ids(await list_tasks(admin, limit=20, offset=20))

    response = await delete_task(admin, second_page[0])

    assert response.status_code == 204, response.text
    first_page = await list_tasks(admin, limit=20, offset=0)
    assert first_page.json()["data"]["total"] == len(tasks) - 1
    assert second_page[0] not in item_ids(first_page)


async def test_the_delete_cell_does_not_affect_deleting(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 刪除不受刪除草稿任務那一格影響."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))
    await set_task_cell(matrix_db, "project_leader", "task.delete", False)

    assert (await delete_task(leader, t1.id)).status_code == 204
    assert (await stored_task(account_db, t1.id)).archived_at is not None


async def test_a_delete_without_the_csrf_header_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: CSRF 不符時刪除被拒絕."""
    creator = await add_creator(account_db)
    t1 = await add_task(account_db, created_by=creator)
    leader = await sign_in(client, account_db, "a@example.com", Role(t1.id, "project_leader"))

    response = await delete_task(leader, t1.id, csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    assert (await stored_task(account_db, t1.id)).archived_at is None
