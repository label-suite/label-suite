"""Shared helpers for the user-management integration tests (spec 06-01).

``admin`` creates a system administrator and signs one device in as it; ``member``
does the same for a platform member. ``MANAGED_USER_KEYS`` is the exact key set of
every ``ManagedUserData``. ``ENDPOINTS`` lists the seven operations with a valid
request each, so one parametrised test can prove a platform member is refused on all.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import set_user, signed_in

__all__ = [
    "ENDPOINTS",
    "MANAGED_USER_KEYS",
    "USERS_PATH",
    "admin",
    "add_accounts",
    "member",
    "user_path",
]

USERS_PATH = "/api/v1/users"

MANAGED_USER_KEYS = frozenset(
    {
        "id",
        "name",
        "email",
        "role",
        "status",
        "createdAt",
        "isSeeder",
        "passwordSetupPending",
        "setupMailUnsent",
    }
)
"""The nine keys of every account in a user-management response."""

T0 = datetime(2026, 11, 1, 0, 0, tzinfo=UTC)
"""The creation time ``add_accounts`` counts up from."""


def user_path(user_id: object, suffix: str = "") -> str:
    """Return ``/api/v1/users/{user_id}`` with an optional sub-resource suffix."""
    return f"{USERS_PATH}/{user_id}{suffix}"


async def admin(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    email: str = "admin@example.com",
    **extra: Any,
) -> tuple[Browser, User]:
    """Create a system administrator with a local password and sign one device in."""
    return await signed_in(client, db, email=email, role="super_admin", **extra)


async def member(
    client: httpx.AsyncClient, db: AsyncSession, *, email: str = "member@example.com"
) -> tuple[Browser, User]:
    """Create a platform member with a local password and sign one device in."""
    return await signed_in(client, db, email=email, role="user")


async def add_accounts(
    db: AsyncSession, count: int, *, prefix: str, name: str = "Lin", **extra: Any
) -> list[User]:
    """Add ``count`` accounts created one minute apart, oldest first.

    Emails are ``{prefix}{n}@example.com``; ``created_at`` is ``T0`` plus ``n`` minutes,
    so the newest is the last one returned.
    """
    users: list[User] = []
    for index in range(count):
        user = await add_user(
            db, email=f"{prefix}{index:02d}@example.com", name=f"{name} {index:02d}", **extra
        )
        await set_user(db, user.id, created_at=T0 + timedelta(minutes=index))
        users.append(user)
    return users


ENDPOINTS: list[tuple[str, str, dict[str, Any] | None]] = [
    ("GET", USERS_PATH, None),
    ("GET", user_path("{target}"), None),
    ("GET", user_path("{target}", "/account-changes"), None),
]
"""Each operation as (method, path with a ``{target}`` placeholder, JSON body)."""


def endpoint_path(path: str, target: uuid.UUID) -> str:
    """Return ``path`` with its ``{target}`` placeholder filled in."""
    return path.replace("{target}", str(target))
