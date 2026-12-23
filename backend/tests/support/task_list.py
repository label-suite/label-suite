"""Shared helpers for the task-list integration tests (spec 03-01; task-list design 決策 13).

Callers are signed in through the real login with ``tests/support/browser.py`` and go
through the real ``require_permission``, ``TaskRoleReader`` and matrix; tasks and
memberships are written to the test database with ``tests/factories/tasks.py``. A test
that changes the matrix uses ``matrix_db`` and ``tests/support/profile.py``'s ``set_cell``
(system-role cells) or ``set_task_cell`` below (task-role cells). The task data is made up
and holds no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.permissions import TaskRole
from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission
from app.modules.task.models import MembershipStatus, Task
from app.modules.task.statuses import TASK_STATUSES, TaskStatus
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.bound_dataset import bind_dataset
from tests.support.browser import Browser

__all__ = [
    "ACCESS",
    "CATALOG",
    "LIST",
    "BASE_TIME",
    "ListSeed",
    "Role",
    "add_creator",
    "delete_task",
    "item",
    "item_ids",
    "list_tasks",
    "seed_list",
    "set_task_cell",
    "sign_in",
    "stored_task",
    "user_id_of",
]

LIST = "/api/v1/tasks"
ACCESS = "/api/v1/task-list-access"
CATALOG = "/api/v1/task-output-type-catalog"

BASE_TIME = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
"""The ``updated_at`` of the oldest seeded task; later ones are a day apart."""


@dataclass(frozen=True)
class Role:
    """One membership to give a signed-in caller.

    Attributes:
        task_id: The task the role is held in.
        role: The task role.
        status: The member status.
    """

    task_id: uuid.UUID
    role: TaskRole
    status: MembershipStatus = "active"


@dataclass(frozen=True)
class ListSeed:
    """The tasks ``seed_list`` writes, all created by ``creator``, who is no member.

    Attributes:
        creator: The creator account.
        by_status: One open task per status; the newest is ``completed``.
        archived: An archived draft task.
    """

    creator: uuid.UUID
    by_status: Mapping[TaskStatus, uuid.UUID]
    archived: uuid.UUID


SEED_OUTPUTS: Mapping[TaskStatus, tuple[str, ...]] = {
    "draft": ("single_label", "free_text"),
    "dry_run_in_progress": ("multi_label",),
    "waiting_iaa_confirmation": ("single_label", "entity_recognition", "free_text"),
    "official_run_in_progress": ("sequence_tagging",),
    "completed": ("relation_identification",),
}
"""The output types of each seeded task, in the task's order."""


async def add_creator(db: AsyncSession, email: str = "task-creator@example.com") -> uuid.UUID:
    """Create the account recorded as the creator of the seeded tasks."""
    return (await add_user(db, email=email)).id


async def seed_list(db: AsyncSession) -> ListSeed:
    """Write one open task per status, a day apart and with a dataset, and one archived draft.

    The names are ``Seed 0`` to ``Seed 4`` in status order; none of them contains a status,
    stage or output-type word of either language.

    Args:
        db: The test session; every write is committed.

    Returns:
        The ids of the written tasks.
    """
    creator = await add_creator(db)
    by_status: dict[TaskStatus, uuid.UUID] = {}
    for day, status in enumerate(TASK_STATUSES):
        task = await add_task(
            db,
            created_by=creator,
            name=f"Seed {day}",
            status=status,
            outputs=SEED_OUTPUTS[status],
            updated_at=BASE_TIME + timedelta(days=day),
        )
        await bind_dataset(db, task.id, rows=2)
        by_status[status] = task.id
    archived = await add_task(db, created_by=creator, name="Seed archived", archived_by=creator)
    return ListSeed(creator=creator, by_status=by_status, archived=archived.id)


async def sign_in(
    client: httpx.AsyncClient,
    db: AsyncSession,
    email: str,
    *roles: Role,
    system_role: str = "user",
) -> Browser:
    """Create an account with ``roles`` and sign it in through the real login.

    Args:
        client: The test client of the app.
        db: The test session; every write is committed.
        email: The new account's Email.
        *roles: The memberships to write, one row each.
        system_role: The account's system role.

    Returns:
        A browser holding the account's sign-in cookies.
    """
    user = await add_user(db, email=email, role=system_role)
    for role in roles:
        await add_membership(
            db,
            task_id=role.task_id,
            user_id=user.id,
            task_role=role.role,
            membership_status=role.status,
        )
    browser = Browser(client)
    assert (await browser.sign_in(email)).status_code == 201
    return browser


async def list_tasks(
    browser: Browser, *, locale: str = "en", **params: str | int
) -> httpx.Response:
    """Send ``GET /api/v1/tasks`` with ``params`` as the query and ``Accept-Language``."""
    return await browser.request("GET", LIST, params=params, headers={"Accept-Language": locale})


def item_ids(response: httpx.Response) -> list[uuid.UUID]:
    """Assert a ``200`` list response and return its task ids, in response order."""
    assert response.status_code == 200, response.text
    return [uuid.UUID(entry["id"]) for entry in response.json()["data"]["items"]]


def item(response: httpx.Response, task_id: uuid.UUID) -> dict[str, Any]:
    """Return the row of ``task_id`` in a ``200`` list response."""
    rows = [e for e in response.json()["data"]["items"] if e["id"] == str(task_id)]
    assert len(rows) == 1, response.text
    row: dict[str, Any] = rows[0]
    return row


async def set_task_cell(
    engine: AsyncEngine, role_key: str, permission_key: str, allowed: bool
) -> None:
    """Store ``allowed`` in the task-role cell ``(role_key, permission_key)``; it must exist."""
    async with engine.begin() as conn:
        result = await conn.execute(
            update(AdminRolePermission)
            .where(
                AdminRolePermission.role_type == "task",
                AdminRolePermission.role_key == role_key,
                AdminRolePermission.permission_key == permission_key,
            )
            .values(allowed=allowed)
        )
        assert result.rowcount == 1


async def stored_task(db: AsyncSession, task_id: uuid.UUID) -> Task:
    """Read the task row as committed now, refreshing it in the session's identity map.

    The session's open transaction is ended first (``account_db`` does not expire on
    commit), so the read sees what the app committed since.
    """
    await db.commit()
    task = await db.scalar(
        select(Task).where(Task.id == task_id).execution_options(populate_existing=True)
    )
    assert task is not None
    return task


async def delete_task(
    browser: Browser, task_id: uuid.UUID | str, *, csrf: bool = True
) -> httpx.Response:
    """Send ``DELETE /api/v1/tasks/{task_id}``, with the CSRF header unless ``csrf`` is false."""
    return await browser.request("DELETE", f"{LIST}/{task_id}", csrf=csrf)


async def user_id_of(db: AsyncSession, email: str) -> uuid.UUID:
    """Return the id of the account with ``email``."""
    user_id = await db.scalar(select(User.id).where(User.email == email))
    assert user_id is not None
    return user_id
