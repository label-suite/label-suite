"""Shared helpers for the profile-settings integration tests (spec 01-04).

``signed_in`` creates an account and returns a ``Browser`` signed in as it; ``turn_off``
and ``set_cell`` switch one system-role cell of the permission matrix through the ``matrix_db``
engine, the way an administrator's change would land; ``assert_error`` checks the error
envelope every refusal shares.
"""

from typing import Any

import httpx
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission
from tests.factories.accounts import PLAIN, add_user
from tests.support.browser import Browser

__all__ = ["PROFILE_KEYS", "assert_error", "set_cell", "set_user", "signed_in", "turn_off"]

PROFILE_KEYS = frozenset(
    {
        "name",
        "contactInfo",
        "maskedEmail",
        "hasPassword",
        "googleLinked",
        "googleEmail",
        "pendingEmailChange",
        "emailChangeAvailable",
        "avatarUrl",
        "canEdit",
    }
)
"""The ten keys of ``data`` in every profile response (spec ``account-profile``)."""


async def signed_in(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    email: str = "user@example.com",
    plain: str = PLAIN,
    **extra: Any,
) -> tuple[Browser, User]:
    """Create an account with a local password and sign one device in as it."""
    user = await add_user(db, email=email, plain=plain, **extra)
    browser = Browser(client)
    assert (await browser.sign_in(email, plain)).status_code == 201
    return browser, user


async def set_user(db: AsyncSession, user_id: object, **values: Any) -> None:
    """Write ``values`` to the account directly, as test set-up."""
    await db.execute(update(User).where(User.id == user_id).values(**values))
    await db.commit()


async def set_cell(engine: AsyncEngine, role_key: str, permission_key: str, allowed: bool) -> None:
    """Set the system-role cell ``(role_key, permission_key)`` to ``allowed``."""
    async with engine.begin() as conn:
        await conn.execute(
            update(AdminRolePermission)
            .where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == role_key,
                AdminRolePermission.permission_key == permission_key,
            )
            .values(allowed=allowed)
        )


async def turn_off(engine: AsyncEngine, role_key: str, permission_key: str) -> None:
    """Set the system-role cell ``(role_key, permission_key)`` to not allowed."""
    await set_cell(engine, role_key, permission_key, False)


def assert_error(response: httpx.Response, status: int, code: str) -> dict[str, Any]:
    """Assert the error envelope: the status, the code and ``data`` and ``errors`` null."""
    body: dict[str, Any] = response.json()
    assert (response.status_code, body["code"]) == (status, code), response.text
    assert body["data"] is None
    if status != 422:
        assert body["errors"] is None
    return body
