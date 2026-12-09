"""Integration tests: using an Email-change link needs the account's edit cell open.

The link needs no sign-in, so the cell asked about is the one of the system role of the
account that owns the pending change, never of whoever posts the link. A closed cell, a
missing cell row and a missing matrix version row all answer the same
``400 ACCOUNT_LINK_UNUSABLE`` as an expired link and leave the Email, the pending change
and every sign-in as they were; opening the cell again makes the same link work.
"""

import httpx
import pytest
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from tests.factories.accounts import PLAIN, add_user, reload_user, sessions_of
from tests.support.browser import Browser
from tests.support.email_change import add_pending, pending_of, verify
from tests.support.profile import assert_error, set_cell, signed_in, turn_off

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
EDIT = "account.profile.edit"
UNUSABLE = ("ACCOUNT_LINK_UNUSABLE", "This link can no longer be used. Please request a new one.")


async def _pending(client: httpx.AsyncClient, db: AsyncSession) -> tuple[Browser, User, str]:
    browser, user = await signed_in(client, db, email=EMAIL)
    return browser, user, await add_pending(db, user.id, NEW)


async def _assert_blocked(
    response: httpx.Response, db: AsyncSession, user: User, *devices: Browser
) -> None:
    body = assert_error(response, 400, UNUSABLE[0])
    assert body["message"] == UNUSABLE[1]
    assert "set-cookie" not in response.headers
    stored = await reload_user(db, user.id)
    assert (stored.email, stored.credential_version) == (EMAIL, user.credential_version)
    row = await pending_of(db, user.id)
    assert row is not None and row.pending_email == NEW
    assert all(s.revoked_at is None for s in await sessions_of(db, user.id))
    for device in devices:
        assert (await device.me()).status_code == 200


async def test_01_04_s199_a_closed_edit_cell_blocks_the_link_like_an_expired_one(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[01-04-S199] 400 with the expired link's code and message; nothing changes."""
    device, user, token = await _pending(client, account_db)
    await turn_off(matrix_db, "user", EDIT)

    response = await verify(client, token)

    await _assert_blocked(response, account_db, user, device)


async def test_01_04_s201_the_same_link_works_once_the_edit_cell_is_open_again(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """[01-04-S201] Blocked once, then the cell opens: the same link answers 204."""
    device_a, user, token = await _pending(client, account_db)
    device_b = Browser(client)
    assert (await device_b.sign_in(EMAIL, PLAIN)).status_code == 201
    await turn_off(matrix_db, "user", EDIT)
    await _assert_blocked(await verify(client, token), account_db, user, device_a, device_b)

    await set_cell(matrix_db, "user", EDIT, True)
    response = await verify(client, token)

    assert response.status_code == 204
    assert (await reload_user(account_db, user.id)).email == NEW
    for device in (device_a, device_b):
        assert (await device.me()).status_code == 401


async def test_the_cell_of_the_changes_owner_decides_not_the_one_who_posts_the_link(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Amy's role is closed: an anonymous browser and a signed-in admin are both refused."""
    _, user, token = await _pending(client, account_db)
    admin, _ = await signed_in(client, account_db, email="admin@example.org", role="super_admin")
    await turn_off(matrix_db, "user", EDIT)

    anonymous = await verify(client, token)
    by_admin = await verify(admin, token)

    await _assert_blocked(anonymous, account_db, user)
    await _assert_blocked(by_admin, account_db, user)
    assert (await admin.me()).status_code == 200


async def test_the_owners_open_cell_lets_the_link_work_while_another_roles_cell_is_closed(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """Only the admin column is closed; a platform member's link still works."""
    _, user, token = await _pending(client, account_db)
    await turn_off(matrix_db, "super_admin", EDIT)

    assert (await verify(client, token)).status_code == 204
    assert (await reload_user(account_db, user.id)).email == NEW


async def test_a_missing_cell_row_blocks_the_link(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    _, user, token = await _pending(client, account_db)
    async with matrix_db.begin() as conn:
        await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == "user",
                AdminRolePermission.permission_key == EDIT,
            )
        )

    await _assert_blocked(await verify(client, token), account_db, user)


async def test_a_missing_matrix_version_row_blocks_the_link_like_a_closed_cell(
    client: httpx.AsyncClient, account_db: AsyncSession, matrix_db: AsyncEngine
) -> None:
    """No matrix version row: 400 ACCOUNT_LINK_UNUSABLE, the Email and the change stay."""
    _, user, token = await _pending(client, account_db)
    async with matrix_db.begin() as conn:
        await conn.execute(delete(AdminRolePermissionVersion))

    await _assert_blocked(await verify(client, token), account_db, user)


async def test_a_link_of_an_account_that_may_not_sign_in_is_still_the_same_refusal(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Regression: the account check keeps its place before the cell is asked about."""
    user = await add_user(account_db, email=EMAIL, is_active=False)
    token = await add_pending(account_db, user.id, NEW)

    assert_error(await verify(client, token), 400, UNUSABLE[0])
