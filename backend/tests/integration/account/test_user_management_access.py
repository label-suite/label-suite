"""Every user-management endpoint refuses a caller with no usable session (spec 06-01).

Through the production app's real authentication: no cookie, the session of an account
that was deactivated, a revoked session and a session past its idle limit all get
``401 AUTH_REQUIRED`` with ``data`` null on each of the eight operations, before any
account is read or written. Write requests from a device that still holds its cookies
carry the CSRF header, so the refusal is the authentication step, not CSRF. With the
system administrator's matrix row for the operation's permission key deleted, each of
the eight answers ``403 PERMISSION_DENIED`` and writes nothing. The platform-member
``403`` on all eight is in ``test_user_list.py``.
"""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditEvent
from app.core.permissions import PermissionKey
from app.modules.account.models import AccountSession, User
from app.modules.admin.models import AdminRolePermission
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_user
from tests.support.users import ENDPOINTS, admin, endpoint_path

pytestmark = pytest.mark.integration

STATES = ["signed-out", "deactivated", "revoked", "idle-expired"]
"""Why the caller has no usable session."""

ENDPOINT_IDS = [f"{method} {path}" for method, path, _ in ENDPOINTS]


async def _unusable(browser: Browser, db: AsyncSession, me: User, state: str) -> None:
    """Make ``browser``'s session unusable in the way ``state`` names."""
    if state == "signed-out":
        browser.cookies.clear()
    elif state == "deactivated":
        await set_user(db, me.id, is_active=False)
    else:
        values = (
            {"revoked_at": datetime.now(UTC)}
            if state == "revoked"
            else {"last_seen_at": datetime.now(UTC) - timedelta(days=8)}
        )
        await db.execute(
            update(AccountSession).where(AccountSession.user_id == me.id).values(**values)
        )
        await db.commit()


@pytest.mark.parametrize("state", STATES)
@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS, ids=ENDPOINT_IDS)
async def test_a_caller_without_a_usable_session_is_refused_on_every_endpoint(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    method: str,
    path: str,
    body: dict[str, object] | None,
    state: str,
) -> None:
    browser, me = await admin(client, account_db)
    await add_user(account_db, email="other-admin@example.com", role="super_admin")
    target = await add_user(account_db, email="ann@example.com", name="Ann Lin", plain=None)
    assert (await browser.request("GET", endpoint_path(ENDPOINTS[0][1], target.id))).is_success
    await _unusable(browser, account_db, me, state)

    response = await browser.request(
        method, endpoint_path(path, target.id), json=body, csrf=method != "GET"
    )

    assert_error(response, 401, "AUTH_REQUIRED")
    for text in ("ann@example.com", "Ann Lin", "admin@example.com", "answer", "groundTruth"):
        assert text not in response.text
    stored = (
        await account_db.execute(
            select(User).where(User.id == target.id).execution_options(populate_existing=True)
        )
    ).scalar_one()
    assert (stored.name, stored.email, stored.is_active) == ("Ann Lin", "ann@example.com", True)
    count = await account_db.execute(select(func.count()).select_from(User))
    assert count.scalar_one() == 3


async def _count(db: AsyncSession, model: type[User] | type[AuditEvent]) -> int:
    return int((await db.execute(select(func.count()).select_from(model))).scalar_one())


@pytest.mark.parametrize(("method", "path", "body"), ENDPOINTS, ids=ENDPOINT_IDS)
async def test_a_missing_matrix_row_refuses_the_system_administrator_on_every_endpoint(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    method: str,
    path: str,
    body: dict[str, object] | None,
) -> None:
    browser, _ = await admin(client, account_db)
    target = await add_user(account_db, email="ann@example.com", name="Ann Lin", plain=None)
    key = (
        PermissionKey.ADMIN_USER_MANAGEMENT_VIEW
        if method == "GET"
        else PermissionKey.ADMIN_USER_MANAGEMENT_MANAGE
    )
    async with matrix_db.begin() as conn:
        removed = await conn.execute(
            delete(AdminRolePermission).where(
                AdminRolePermission.role_type == "system",
                AdminRolePermission.role_key == "super_admin",
                AdminRolePermission.permission_key == key.value,
            )
        )
    assert removed.rowcount == 1
    accounts, records = await _count(account_db, User), await _count(account_db, AuditEvent)

    response = await browser.request(
        method, endpoint_path(path, target.id), json=body, csrf=method != "GET"
    )

    assert_error(response, 403, "PERMISSION_DENIED")
    for text in ("ann@example.com", "Ann Lin", "admin@example.com"):
        assert text not in response.text
    stored = (
        await account_db.execute(
            select(User).where(User.id == target.id).execution_options(populate_existing=True)
        )
    ).scalar_one()
    assert (stored.name, stored.email, stored.is_active) == ("Ann Lin", "ann@example.com", True)
    assert (await _count(account_db, User), await _count(account_db, AuditEvent)) == (
        accounts,
        records,
    )
