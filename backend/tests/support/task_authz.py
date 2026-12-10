"""Shared helpers for the task-scoped authorization integration tests.

``test_authz_task*.py`` sign callers in through the real login and go through the real
``require_permission``, ``TaskRoleReader`` and matrix provider. Tasks and memberships are
written to the test database with ``tests/factories/tasks.py``; nothing stands in for the
membership read. The task data is made up and holds no ground-truth answer (Hard Rule 6).
"""

import json
import uuid
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import MembershipStatus
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.browser import Browser

__all__ = [
    "ANSWER_WORDS",
    "MISSING",
    "Tasks",
    "add_tasks",
    "assert_granted",
    "assert_no_answer",
    "assert_status",
    "get",
    "not_found_message",
    "sign_in_member",
]

MISSING = "/api/v1/no-such-resource"
"""A path no route serves; its ``404`` message is the plain "not found" one."""

ANSWER_WORDS = ("answer", "groundTruth", "isTestItem")
"""Words a response must never carry where ground truth could be named."""


@dataclass(frozen=True)
class Tasks:
    """The tasks a test works on, all created by one account that is no member of them.

    Attributes:
        t: An open task.
        u: A second open task.
        archived: An archived task.
    """

    t: uuid.UUID
    u: uuid.UUID
    archived: uuid.UUID


async def add_tasks(db: AsyncSession) -> Tasks:
    """Create the creator account and the tasks of ``Tasks`` in the database.

    Args:
        db: The test session; every write is committed.

    Returns:
        The ids of the created tasks.
    """
    creator = await add_user(db, email="task-creator@example.com")
    t = await add_task(db, created_by=creator.id, name="Task T")
    u = await add_task(db, created_by=creator.id, name="Task U")
    archived = await add_task(db, created_by=creator.id, name="Task A", archived_by=creator.id)
    return Tasks(t=t.id, u=u.id, archived=archived.id)


async def sign_in_member(
    client: httpx.AsyncClient,
    db: AsyncSession,
    email: str,
    task_id: uuid.UUID | None,
    *roles: TaskRole,
    system_role: str = "user",
    status: MembershipStatus = "active",
) -> Browser:
    """Create an account, give it ``roles`` in ``task_id`` and sign it in.

    Args:
        client: The test client of the app.
        db: The test session; every write is committed.
        email: The new account's email.
        task_id: The task the roles are held in; ``None`` gives no membership.
        *roles: The task roles, one membership row each.
        system_role: The account's system role.
        status: The member status of every given role.

    Returns:
        A browser holding the account's sign-in cookies.
    """
    user = await add_user(db, email=email, role=system_role)
    if task_id is not None:
        for role in roles:
            await add_membership(
                db, task_id=task_id, user_id=user.id, task_role=role, membership_status=status
            )
    browser = Browser(client)
    assert (await browser.sign_in(email)).status_code == 201
    return browser


async def get(browser: Browser, path: str) -> httpx.Response:
    """Send ``GET path`` with the browser's cookies."""
    return await browser.request("GET", path)


def assert_granted(response: httpx.Response) -> None:
    """Assert the probe let the caller through."""
    assert response.status_code == 200, response.text
    assert response.json()["data"] == {"granted": True}


def assert_status(response: httpx.Response, status: int, code: str) -> dict[str, Any]:
    """Assert an error envelope with ``status`` and ``code`` and no data; return the body."""
    body: dict[str, Any] = response.json()
    assert response.status_code == status, response.text
    assert body["code"] == code
    assert body["data"] is None
    return body


def assert_no_answer(body: dict[str, Any], task_id: uuid.UUID) -> None:
    """Assert the serialized body names no answer field and not the task's id."""
    serialized = json.dumps(body)
    for word in ANSWER_WORDS:
        assert word not in serialized
    assert str(task_id) not in serialized


async def not_found_message(browser: Browser) -> str:
    """Return the ``message`` of the plain ``404`` for the browser's language."""
    return str((await get(browser, MISSING)).json()["message"])
