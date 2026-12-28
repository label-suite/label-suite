"""Acting roles with a key each, on the real app (spec permission-authorization, #773).

The login, the memberships, the matrix and the probe route's ``require_acting_permission`` are
real; only the condition that says whether the task can be seen is the probe's own.
"""

from collections.abc import Iterator

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.authz_probe import ACTING_VISIBLE, acting_work_path
from tests.support.task_authz import (
    MISSING,
    Tasks,
    add_tasks,
    assert_granted,
    assert_status,
    get,
    sign_in_member,
)
from tests.support.task_list import set_task_cell

pytestmark = pytest.mark.integration

ANNOTATE = "annotation.annotate"


@pytest.fixture
async def tasks(account_db: AsyncSession) -> Tasks:
    return await add_tasks(account_db)


@pytest.fixture(autouse=True)
def _everything_can_be_seen() -> Iterator[None]:
    ACTING_VISIBLE.hidden.clear()
    yield
    ACTING_VISIBLE.hidden.clear()


async def test_each_acting_role_uses_its_own_key(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 每種作用角色用自己的權限鍵."""
    both = await sign_in_member(
        client, account_db, "both@example.com", tasks.t, "annotator", "reviewer"
    )
    await set_task_cell(matrix_db, "annotator", ANNOTATE, False)

    refused = await get(both, acting_work_path(tasks.t, "annotator"))

    assert_status(refused, 403, "PERMISSION_DENIED")
    assert_granted(await get(both, acting_work_path(tasks.t, "reviewer")))


async def test_a_role_without_a_key_is_not_found(
    client: httpx.AsyncClient, account_db: AsyncSession, tasks: Tasks
) -> None:
    """Scenario: 不在對照裡的角色."""
    leader = await sign_in_member(
        client, account_db, "leader@example.com", tasks.t, "project_leader"
    )

    for role in ("project_leader", "annotator", "owner"):
        assert_status(await get(leader, acting_work_path(tasks.t, role)), 404, "NOT_FOUND")


async def test_not_seeing_the_task_comes_before_not_being_allowed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine, tasks: Tasks
) -> None:
    """Scenario: 權限關掉而且看不到 and 權限開著但看不到."""
    caller = await sign_in_member(client, account_db, "a@example.com", tasks.t, "annotator")
    ACTING_VISIBLE.hidden.add(tasks.t)
    path = acting_work_path(tasks.t, "annotator")

    open_cell = assert_status(await get(caller, path), 404, "NOT_FOUND")
    await set_task_cell(matrix_db, "annotator", ANNOTATE, False)
    closed_cell = assert_status(await get(caller, path), 404, "NOT_FOUND")
    absent = assert_status(await get(caller, MISSING), 404, "NOT_FOUND")
    ACTING_VISIBLE.hidden.clear()
    seen = assert_status(await get(caller, path), 403, "PERMISSION_DENIED")

    for body in (open_cell, closed_cell, absent, seen):
        del body["traceId"], body["timestamp"]
    assert open_cell == closed_cell == absent
    assert str(tasks.t) not in repr(seen)
