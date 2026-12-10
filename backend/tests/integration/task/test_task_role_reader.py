"""Integration tests for ``TaskRoleReader`` on the test database (task-layer-authz design D3).

Only an ``active`` membership of a task that is not archived is effective; invited,
disabled and removed rows, archived tasks, other tasks and missing tasks give no role.
``active_roles`` and ``active_roles_by_task`` share one query; statements are counted with
SQLAlchemy's ``before_cursor_execute`` event on the session's engine. Rows are written
with ``tests/factories``; ``account_db`` empties the task and account tables around each
test, so PostgreSQL runs that share one database start and end empty.
"""

import uuid
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from typing import cast

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.permissions import TaskRole
from app.modules.account.models import User
from app.modules.task.models import MembershipStatus, Task
from app.modules.task.service import MAX_TASK_IDS, TaskRoleReader
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task

pytestmark = pytest.mark.integration


@contextmanager
def _statements(db: AsyncSession) -> Iterator[list[str]]:
    """Collect every statement the session's engine sends while the block runs."""
    sync_engine = cast(AsyncEngine, db.bind).sync_engine
    seen: list[str] = []

    def record(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        seen.append(statement)

    event.listen(sync_engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(sync_engine, "before_cursor_execute", record)


async def _counted[T](db: AsyncSession, call: Callable[[], Awaitable[T]]) -> tuple[T, int]:
    with _statements(db) as seen:
        result = await call()
    return result, len(seen)


async def _member(
    db: AsyncSession,
    task: Task,
    user: User,
    *roles: TaskRole,
    status: MembershipStatus = "active",
) -> None:
    for role in roles:
        await add_membership(
            db, task_id=task.id, user_id=user.id, task_role=role, membership_status=status
        )


async def _setup(db: AsyncSession) -> tuple[User, User, Task]:
    """Return a task creator, a second account and one open task."""
    creator = await add_user(db, email="creator@example.com")
    member = await add_user(db, email="member@example.com")
    task = await add_task(db, created_by=creator.id)
    return creator, member, task


# --- one task ---------------------------------------------------------------------------


async def test_an_active_member_reads_the_one_role(account_db: AsyncSession) -> None:
    _, member, task = await _setup(account_db)
    await _member(account_db, task, member, "reviewer")

    roles = await TaskRoleReader().active_roles(account_db, task.id, member.id)

    assert roles == frozenset({"reviewer"})


async def test_an_active_member_reads_every_role_held(account_db: AsyncSession) -> None:
    _, member, task = await _setup(account_db)
    await _member(account_db, task, member, "project_leader", "reviewer", "annotator")

    roles = await TaskRoleReader().active_roles(account_db, task.id, member.id)

    assert roles == frozenset({"project_leader", "reviewer", "annotator"})


@pytest.mark.parametrize("status", ["disabled", "invited", "removed"])
async def test_a_membership_that_is_not_active_gives_no_role(
    account_db: AsyncSession, status: MembershipStatus
) -> None:
    """Scenario: 失效的成員身分被拒絕 (the reader half: no role is read)."""
    _, member, task = await _setup(account_db)
    await _member(account_db, task, member, "reviewer", status=status)

    assert await TaskRoleReader().active_roles(account_db, task.id, member.id) == frozenset()


async def test_only_the_active_role_counts_when_another_is_disabled(
    account_db: AsyncSession,
) -> None:
    _, member, task = await _setup(account_db)
    await _member(account_db, task, member, "reviewer")
    await _member(account_db, task, member, "annotator", status="disabled")

    roles = await TaskRoleReader().active_roles(account_db, task.id, member.id)

    assert roles == frozenset({"reviewer"})


async def test_joining_again_after_removal_reads_the_new_row(account_db: AsyncSession) -> None:
    _, member, task = await _setup(account_db)
    await _member(account_db, task, member, "annotator", status="removed")
    await _member(account_db, task, member, "annotator")

    roles = await TaskRoleReader().active_roles(account_db, task.id, member.id)

    assert roles == frozenset({"annotator"})


@pytest.mark.parametrize("status", ["active", "invited", "disabled", "removed"])
async def test_an_archived_task_gives_no_role_for_any_member_status(
    account_db: AsyncSession, status: MembershipStatus
) -> None:
    """Scenario: 已封存任務的成員一律當成找不到 (the reader half: no role is read)."""
    creator = await add_user(account_db, email="creator@example.com")
    member = await add_user(account_db, email="member@example.com")
    task = await add_task(account_db, created_by=creator.id, archived_by=creator.id)
    await _member(account_db, task, member, "project_leader", status=status)

    assert await TaskRoleReader().active_roles(account_db, task.id, member.id) == frozenset()


async def test_a_role_in_another_task_gives_no_role_here(account_db: AsyncSession) -> None:
    """Scenario: 換成另一個任務被拒絕 (the reader half: no role is read)."""
    creator, member, task = await _setup(account_db)
    other = await add_task(account_db, created_by=creator.id, name="Other task")
    await _member(account_db, other, member, "project_leader")

    assert await TaskRoleReader().active_roles(account_db, task.id, member.id) == frozenset()


async def test_another_accounts_role_gives_no_role(account_db: AsyncSession) -> None:
    creator, member, task = await _setup(account_db)
    await _member(account_db, task, creator, "project_leader")

    assert await TaskRoleReader().active_roles(account_db, task.id, member.id) == frozenset()


async def test_a_task_that_does_not_exist_gives_no_role(account_db: AsyncSession) -> None:
    _, member, _ = await _setup(account_db)

    roles = await TaskRoleReader().active_roles(account_db, uuid.uuid4(), member.id)

    assert roles == frozenset()


async def test_reading_one_task_is_one_query(account_db: AsyncSession) -> None:
    _, member, task = await _setup(account_db)
    await _member(account_db, task, member, "reviewer", "annotator")

    roles, queries = await _counted(
        account_db, lambda: TaskRoleReader().active_roles(account_db, task.id, member.id)
    )

    assert roles == frozenset({"reviewer", "annotator"})
    assert queries == 1


# --- a batch of tasks ------------------------------------------------------------------


async def test_a_batch_reports_each_tasks_roles_and_an_empty_set_without_one(
    account_db: AsyncSession,
) -> None:
    creator, member, led = await _setup(account_db)
    both = await add_task(account_db, created_by=creator.id, name="Both")
    none = await add_task(account_db, created_by=creator.id, name="None")
    archived = await add_task(
        account_db, created_by=creator.id, name="Archived", archived_by=creator.id
    )
    await _member(account_db, led, member, "project_leader")
    await _member(account_db, both, member, "reviewer", "annotator")
    await _member(account_db, archived, member, "reviewer")
    missing = uuid.uuid4()

    roles = await TaskRoleReader().active_roles_by_task(
        account_db, [led.id, both.id, none.id, archived.id, missing], member.id
    )

    assert roles == {
        led.id: frozenset({"project_leader"}),
        both.id: frozenset({"reviewer", "annotator"}),
        none.id: frozenset(),
        archived.id: frozenset(),
        missing: frozenset(),
    }


async def test_a_full_page_of_tasks_is_read_in_one_query(account_db: AsyncSession) -> None:
    creator = await add_user(account_db, email="creator@example.com")
    member = await add_user(account_db, email="member@example.com")
    tasks = [
        await add_task(account_db, created_by=creator.id, name=f"Task {n}")
        for n in range(MAX_TASK_IDS)
    ]
    for task in tasks[::10]:
        await _member(account_db, task, member, "annotator")
    task_ids = [task.id for task in tasks]

    roles, queries = await _counted(
        account_db,
        lambda: TaskRoleReader().active_roles_by_task(account_db, task_ids, member.id),
    )

    assert MAX_TASK_IDS == 100
    assert queries == 1
    assert set(roles) == set(task_ids)
    assert sum(1 for held in roles.values() if held == frozenset({"annotator"})) == 10


async def test_more_than_the_page_limit_is_refused_before_any_query(
    account_db: AsyncSession,
) -> None:
    task_ids = [uuid.uuid4() for _ in range(MAX_TASK_IDS + 1)]

    with _statements(account_db) as seen, pytest.raises(ValueError, match="100"):
        await TaskRoleReader().active_roles_by_task(account_db, task_ids, uuid.uuid4())

    assert seen == []


async def test_an_empty_batch_returns_nothing_without_a_query(account_db: AsyncSession) -> None:
    roles, queries = await _counted(
        account_db, lambda: TaskRoleReader().active_roles_by_task(account_db, [], uuid.uuid4())
    )

    assert roles == {}
    assert queries == 0
