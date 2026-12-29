"""Shared helpers for the task member management tests (spec task-members; api-contract.md).

``overview_path`` and friends name the member endpoints. ``add_member`` writes an account
and one membership straight to the test database, ``add_invitation`` a pending invitation,
the way member management and an accepted invitation would; nothing bypasses a database
constraint. The data is made up and holds no ground-truth answer (Hard Rule 6).
"""

import hashlib
import uuid
from datetime import datetime, timedelta
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.permissions import TaskRole
from app.modules.task.models import MembershipStatus, TaskMemberInvitation, TaskMembership
from tests.factories.accounts import add_user
from tests.support.browser import Browser

__all__ = [
    "MEMBER_KEYS",
    "MEMBER_SORTS",
    "OVERVIEW_KEYS",
    "add_invitation",
    "add_member",
    "invitation_path",
    "invitations_path",
    "impact_path",
    "membership_path",
    "memberships_path",
    "overview",
    "overview_path",
    "resend_path",
    "search_path",
    "status_path",
]

OVERVIEW_KEYS = {
    "members",
    "reviewAssignments",
    "invitationAvailable",
    "searchMinLength",
    "searchLimit",
}
"""The keys of ``getTaskMemberOverview``'s ``data``."""

MEMBER_KEYS = {
    "kind",
    "id",
    "name",
    "deletedCode",
    "email",
    "taskRole",
    "status",
    "reviewLoad",
    "joinedAt",
    "lastActivityAt",
    "lastActiveLeader",
}
"""The keys of one member row."""


MEMBER_SORTS = (
    "name.asc",
    "name.desc",
    "review_load.asc",
    "review_load.desc",
    "joined_at.asc",
    "joined_at.desc",
    "last_active.asc",
    "last_active.desc",
)
"""Every order the member list can be asked for, as the contract writes it."""


def overview_path(task_id: uuid.UUID | str) -> str:
    """The path of ``getTaskMemberOverview``."""
    return f"/api/v1/tasks/{task_id}/task-member-overview"


def search_path(task_id: uuid.UUID | str) -> str:
    """The path of ``getTaskMemberSearch``."""
    return f"/api/v1/tasks/{task_id}/task-member-search"


def memberships_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskMembership``."""
    return f"/api/v1/tasks/{task_id}/task-memberships"


def membership_path(task_id: uuid.UUID | str, membership_id: uuid.UUID | str) -> str:
    """The path of ``deleteTaskMembership``."""
    return f"/api/v1/tasks/{task_id}/task-memberships/{membership_id}"


def status_path(task_id: uuid.UUID | str, membership_id: uuid.UUID | str) -> str:
    """The path of ``updateTaskMembershipStatus``."""
    return f"/api/v1/tasks/{task_id}/task-membership-statuses/{membership_id}"


def impact_path(task_id: uuid.UUID | str, membership_id: uuid.UUID | str) -> str:
    """The path of ``getTaskMembershipImpact``."""
    return f"/api/v1/tasks/{task_id}/task-membership-impacts/{membership_id}"


def invitations_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskMemberInvitation``."""
    return f"/api/v1/tasks/{task_id}/task-member-invitations"


def invitation_path(task_id: uuid.UUID | str, invitation_id: uuid.UUID | str) -> str:
    """The path of ``deleteTaskMemberInvitation``."""
    return f"/api/v1/tasks/{task_id}/task-member-invitations/{invitation_id}"


def resend_path(task_id: uuid.UUID | str, invitation_id: uuid.UUID | str) -> str:
    """The path of ``createTaskMemberInvitationMail``."""
    return f"{invitation_path(task_id, invitation_id)}/task-member-invitation-mails"


async def add_member(
    db: AsyncSession,
    task_id: uuid.UUID,
    name: str,
    role: TaskRole = "annotator",
    status: MembershipStatus = "active",
    *,
    email: str | None = None,
    created_at: datetime | None = None,
    **account: Any,
) -> TaskMembership:
    """Create an account named ``name`` and give it one membership in the task.

    Args:
        db: The test session; every write is committed.
        task_id: The task.
        name: The account's name; its Email is ``<name>@example.com`` unless given.
        role: The task role.
        status: The member status.
        email: The account's Email.
        created_at: When the membership was created; now when omitted.
        **account: More fields for ``add_user`` (``is_active``, ``anonymized`` ...).
    """
    user = await add_user(
        db, email=email or f"{name.lower().replace(' ', '.')}@example.com", name=name, **account
    )
    membership = TaskMembership(
        id=uuid.uuid4(),
        task_id=task_id,
        user_id=user.id,
        task_role=role,
        membership_status=status,
        **({} if created_at is None else {"created_at": created_at}),
    )
    db.add(membership)
    await db.commit()
    return membership


async def add_invitation(
    db: AsyncSession,
    task_id: uuid.UUID,
    email: str,
    role: TaskRole,
    invited_by: uuid.UUID,
    *,
    token: str | None = None,
    sent_ago: timedelta = timedelta(0),
) -> TaskMemberInvitation:
    """Write one pending invitation, sent ``sent_ago`` before now.

    Its token is ``token`` or a fresh one, stored hashed.
    """
    raw = token or uuid.uuid4().hex
    invitation = TaskMemberInvitation(
        id=uuid.uuid4(),
        task_id=task_id,
        email=email,
        task_role=role,
        token_hash=hashlib.sha256(raw.encode()).hexdigest(),
        invited_by_user_id=invited_by,
        created_at=utc_now() - sent_ago,
    )
    db.add(invitation)
    await db.commit()
    return invitation


async def overview(browser: Browser, task_id: uuid.UUID, **params: str | int) -> dict[str, Any]:
    """Read the member overview and return ``data``; the read must succeed."""
    response = await browser.request("GET", overview_path(task_id), params=params)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def json_request(
    browser: Browser, method: str, path: str, body: object = None, *, csrf: bool = True
) -> httpx.Response:
    """Send a member write with a JSON body, with the CSRF header unless ``csrf`` is off."""
    if body is None:
        return await browser.request(method, path, csrf=csrf)
    return await browser.request(method, path, csrf=csrf, json=body)
