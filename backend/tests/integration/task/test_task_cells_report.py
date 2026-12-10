"""A page of tasks reported for one task-layer key, on the test database (design D4, D13).

The report is what a task list does: ``TaskRoleReader().active_roles_by_task`` reads the
caller's effective roles once, ``Authorizer.task_cells`` reads the key's cells once with
the real ``AdminPermissionMatrixProvider``, and ``TaskCells.allows`` decides each task.
Covers every Scenario of spec ``permission-authorization`` "回報某個帳號在一批任務的任務層格
開關"; the read failures go through the report probe route so the request's envelope is
checked too. Tests that change the matrix use ``matrix_db``; ``account_db`` empties the task
and account tables around each test. Statements are counted with SQLAlchemy's
``before_cursor_execute`` event.
"""

import uuid
from collections.abc import AsyncIterator, Iterator, Sequence
from contextlib import contextmanager
from typing import Any, cast

import httpx
import pytest
from fastapi import FastAPI, Request
from sqlalchemy import delete, event, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.authz import Authorizer, MatrixLookup
from app.core.db import get_db
from app.core.permissions import PermissionKey, PermissionLayer, TaskRole
from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from app.modules.admin.service import AdminPermissionMatrixProvider
from app.modules.task.models import MembershipStatus
from app.modules.task.service import MAX_TASK_IDS, TaskRoleReader
from tests.authz_probe import task_cells_path
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.task_authz import assert_status, get, sign_in_member

pytestmark = pytest.mark.integration

VIEW = "task.detail.view"


async def _report(
    db: AsyncSession,
    user: User,
    task_ids: Sequence[uuid.UUID],
    key: str = VIEW,
    *,
    acting_role: TaskRole | None = None,
) -> list[bool]:
    """Report ``key`` for ``user`` over ``task_ids`` the way a task list will."""
    roles = await TaskRoleReader().active_roles_by_task(db, task_ids, user.id)
    cells = await Authorizer(AdminPermissionMatrixProvider()).task_cells(
        cast(PermissionKey, key), db
    )
    return [cells.allows(roles[task], acting_role=acting_role) for task in task_ids]


async def _task(db: AsyncSession, creator: User, *, archived: bool = False) -> uuid.UUID:
    task = await add_task(db, created_by=creator.id, archived_by=creator.id if archived else None)
    return task.id


async def _join(
    db: AsyncSession,
    task_id: uuid.UUID,
    user: User,
    *roles: TaskRole,
    status: MembershipStatus = "active",
) -> None:
    for role in roles:
        await add_membership(
            db, task_id=task_id, user_id=user.id, task_role=role, membership_status=status
        )


async def _people(db: AsyncSession) -> tuple[User, User]:
    """Return a task creator who joins nothing and the member being reported on."""
    creator = await add_user(db, email="creator@example.com")
    member = await add_user(db, email="member@example.com")
    return creator, member


@contextmanager
def _statements(db: AsyncSession) -> Iterator[list[str]]:
    sync_engine = cast(AsyncEngine, db.bind).sync_engine
    seen: list[str] = []

    def record(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        seen.append(statement)

    event.listen(sync_engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(sync_engine, "before_cursor_execute", record)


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


async def test_a_page_reports_each_task_on_its_own(account_db: AsyncSession) -> None:
    """Scenario: 一頁任務各自回報看不看得了詳情."""
    creator, member = await _people(account_db)
    a, b, c, d = [await _task(account_db, creator) for _ in range(4)]
    await _join(account_db, a, member, "project_leader")
    await _join(account_db, b, member, "reviewer")
    await _join(account_db, c, member, "annotator")

    result = await _report(account_db, member, [a, b, c, d])

    assert result == [True, True, False, False]
    assert all(type(value) is bool for value in result)


async def test_a_task_without_an_effective_membership_is_reported_closed(
    account_db: AsyncSession,
) -> None:
    """Scenario: 沒有生效成員身分的任務回報為否."""
    creator, member = await _people(account_db)
    e, f, g = [await _task(account_db, creator) for _ in range(3)]
    h = await _task(account_db, creator, archived=True)
    await _join(account_db, e, member, "project_leader", status="disabled")
    await _join(account_db, f, member, "project_leader", status="invited")
    await _join(account_db, g, member, "project_leader", status="removed")
    await _join(account_db, h, member, "project_leader")
    admin = await add_user(account_db, email="admin@example.com", role="super_admin")

    assert await _report(account_db, member, [e, f, g, h]) == [False] * 4
    assert await _report(account_db, admin, [e]) == [False]


async def test_a_missing_task_cell_or_version_is_reported_closed(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 任務層的格缺列或矩陣版本不存在時回報為否."""
    creator, member = await _people(account_db)
    a, b = await _task(account_db, creator), await _task(account_db, creator)
    await _join(account_db, a, member, "project_leader")
    await _join(account_db, b, member, "reviewer")
    async with matrix_db.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "task",
                AdminRolePermission.role_key == "project_leader",
                AdminRolePermission.permission_key == VIEW,
            )
        )

    assert await _report(account_db, member, [a]) == [False]
    assert await _report(account_db, member, [b]) == [True]
    async with matrix_db.begin() as conn:
        await conn.execute(delete(AdminRolePermissionVersion))
    assert await _report(account_db, member, [b]) == [False]


async def test_an_outside_cell_stored_as_on_is_reported_closed(
    account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Scenario: 上限外的格被打開時回報為否."""
    creator, member = await _people(account_db)
    c = await _task(account_db, creator)
    await _join(account_db, c, member, "annotator")
    await _store(matrix_db, "annotator", VIEW, True)

    assert await _report(account_db, member, [c]) == [False]


@pytest.mark.parametrize("key", ["task.delete", "task.list.view", "task.unknown.view"])
async def test_a_key_that_cannot_be_granted_is_reported_closed(
    account_db: AsyncSession, matrix_db: AsyncEngine, key: str
) -> None:
    """Scenario: 認不得、待啟用或錯層的鍵回報為否."""
    creator, member = await _people(account_db)
    a = await _task(account_db, creator)
    await _join(account_db, a, member, "project_leader")

    assert await _report(account_db, member, [a], key) == [False]


async def test_the_union_and_the_acting_role(account_db: AsyncSession) -> None:
    """Scenario: 回報時多角色取聯集，指定作用角色時只看那一個."""
    creator, member = await _people(account_db)
    b = await _task(account_db, creator)
    await _join(account_db, b, member, "reviewer", "annotator")

    assert await _report(account_db, member, [b]) == [True]
    assert await _report(account_db, member, [b], acting_role="annotator") == [False]
    assert await _report(account_db, member, [b], acting_role="project_leader") == [False]


async def test_a_page_costs_the_same_queries_as_one_task(account_db: AsyncSession) -> None:
    """Scenario: 一頁任務只讀一次成員身分與一次矩陣."""
    creator, member = await _people(account_db)
    tasks = [await _task(account_db, creator) for _ in range(MAX_TASK_IDS)]
    for task in tasks:
        await _join(account_db, task, member, "reviewer")

    with _statements(account_db) as page:
        page_result = await _report(account_db, member, tasks)
    with _statements(account_db) as single:
        single_result = await _report(account_db, member, tasks[:1])

    assert page_result == [True] * MAX_TASK_IDS
    assert single_result == [True]
    assert len(page) == len(single) == 3


async def test_more_than_a_page_fails_the_whole_report(account_db: AsyncSession) -> None:
    """Scenario: 一次超過 100 個任務時整個回報失敗."""
    _, member = await _people(account_db)

    with pytest.raises(ValueError, match="100"):
        await _report(account_db, member, [uuid.uuid4() for _ in range(MAX_TASK_IDS + 1)])


# --- read failures, through the report probe route -------------------------------------


class MembershipReadFails:
    """A request session whose reads of ``task_membership`` fail; others pass through.

    Signing in reads ``users`` through the same ``get_db`` session, so only the
    membership read is made to fail, the way a lost connection would fail it.
    """

    def __init__(self, inner: AsyncSession) -> None:
        self._inner = inner

    async def execute(self, statement: Any, *args: Any, **kwargs: Any) -> Any:
        if "task_membership" in str(statement):
            raise OperationalError(str(statement), {}, Exception("connection lost"))
        return await self._inner.execute(statement, *args, **kwargs)

    def __getattr__(self, name: str) -> Any:
        return getattr(self._inner, name)


class FailingMatrix:
    """A ``PermissionMatrixProvider`` whose every lookup fails like a lost connection."""

    async def lookup(
        self,
        db: AsyncSession,
        layer: PermissionLayer,
        key: PermissionKey,
        role_keys: frozenset[str],
    ) -> MatrixLookup:
        raise OperationalError("SELECT version", {}, Exception("connection lost"))


def _assert_failed_without_a_report(response: httpx.Response) -> None:
    body = assert_status(response, 500, "INTERNAL_ERROR")
    assert "allowed" not in response.text
    assert body["data"] is None


async def test_the_report_probe_answers_one_boolean_per_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    creator = await add_user(account_db, email="creator@example.com")
    a, d = await _task(account_db, creator), await _task(account_db, creator)
    leader = await sign_in_member(client, account_db, "leader@example.com", a, "project_leader")

    response = await get(leader, task_cells_path(VIEW, [a, d]))

    assert response.status_code == 200, response.text
    assert response.json()["data"] == {"allowed": [True, False]}


async def test_a_failed_membership_read_fails_the_request(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否 (membership)."""
    creator = await add_user(account_db, email="creator@example.com")
    a = await _task(account_db, creator)
    leader = await sign_in_member(client, account_db, "leader@example.com", a, "project_leader")

    async def failing_db(request: Request) -> AsyncIterator[Any]:
        async with request.app.state.sessionmaker() as session:
            yield MembershipReadFails(session)

    # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design decision 13
    app.dependency_overrides[get_db] = failing_db
    try:
        response = await get(leader, task_cells_path(VIEW, [a]))
    finally:
        # nosemgrep: label-suite-test-dependency-overrides -- T4 fault injection, design decision 13
        app.dependency_overrides.pop(get_db)

    _assert_failed_without_a_report(response)


async def test_a_failed_matrix_read_fails_the_request(
    app: FastAPI, client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 讀不到成員身分或矩陣時請求失敗而不是回報為否 (matrix)."""
    creator = await add_user(account_db, email="creator@example.com")
    a = await _task(account_db, creator)
    leader = await sign_in_member(client, account_db, "leader@example.com", a, "project_leader")
    app.state.permission_matrix_provider = FailingMatrix()

    _assert_failed_without_a_report(await get(leader, task_cells_path(VIEW, [a])))
