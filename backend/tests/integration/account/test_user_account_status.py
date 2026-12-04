"""Integration tests for ``updateAccountStatus`` (spec 06-01, task 3.2).

Through the production app on the test database: deactivating and activating, the
Seeder and last-administrator protections, deactivating oneself and the audit records.
What a deactivation ends (sessions, links, pending Email changes, Google sign-in) is in
``test_user_account_status_effects.py``.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user, reload_user, sessions_of
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_user, signed_in
from tests.support.users import USERS_PATH, admin, audit_rows, refused_audit_writes, user_path

pytestmark = pytest.mark.integration

INACTIVE = {"status": "inactive"}
ACTIVE = {"status": "active"}


def _status(user_id: object) -> str:
    return user_path(user_id, "/account-status")


async def test_a_signed_in_account_is_deactivated_kept_in_the_list_and_shut_out(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S35] B is marked inactive, stays listed, is refused next time and cannot sign in."""
    browser, me = await admin(audit_client, audit_db)
    device, b = await signed_in(audit_client, audit_db, email="bee@example.com")

    response = await browser.request("PUT", _status(b.id), json=INACTIVE, csrf=True)

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert (data["user"]["status"], data["thisDeviceSignedOut"]) == ("inactive", False)
    listed = await browser.request("GET", USERS_PATH, params={"status": "inactive"})
    assert [item["id"] for item in listed.json()["data"]["items"]] == [str(b.id)]
    assert_error(await device.me(), 401, "AUTH_REQUIRED")
    assert (await Browser(audit_client).sign_in("bee@example.com")).status_code == 401
    (row,) = await audit_rows(audit_db, b.id)
    assert (row.action, row.actor_user_id, row.actor_role) == (
        "user.deactivated",
        me.id,
        "super_admin",
    )
    assert row.payload_summary["changes"] == {"is_active": {"from": True, "to": False}}


async def test_an_activated_account_signs_in_again_but_old_sessions_stay_ended(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S37] B is active again and can sign in; the session before stays ended."""
    browser, me = await admin(audit_client, audit_db)
    device, b = await signed_in(audit_client, audit_db, email="bee@example.com")
    assert (await browser.request("PUT", _status(b.id), json=INACTIVE, csrf=True)).is_success

    response = await browser.request("PUT", _status(b.id), json=ACTIVE, csrf=True)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["user"]["status"] == "active"
    assert_error(await device.me(), 401, "AUTH_REQUIRED")
    assert (await Browser(audit_client).sign_in("bee@example.com")).status_code == 201
    rows = await audit_rows(audit_db, b.id)
    assert [row.action for row in rows] == ["user.deactivated", "user.activated"]
    assert (rows[1].actor_user_id, rows[1].actor_role) == (me.id, "super_admin")
    assert rows[1].payload_summary["changes"] == {"is_active": {"from": False, "to": True}}


async def test_asking_for_the_current_status_writes_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    device, b = await signed_in(audit_client, audit_db, email="bee@example.com")
    off = await add_user(audit_db, email="off@example.com", is_active=False)

    on_again = await browser.request("PUT", _status(b.id), json=ACTIVE, csrf=True)
    off_again = await browser.request("PUT", _status(off.id), json=INACTIVE, csrf=True)

    assert (on_again.status_code, off_again.status_code) == (200, 200)
    assert off_again.json()["data"]["user"]["status"] == "inactive"
    assert (await device.me()).status_code == 200
    assert await audit_rows(audit_db) == []


async def test_the_seeder_admin_cannot_be_deactivated_by_anyone(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S38] Deactivating the Seeder admin directly is refused, by others or itself."""
    browser, _ = await admin(audit_client, audit_db)
    seed_device, seeder = await signed_in(
        audit_client, audit_db, email="seeder@example.com", role="super_admin", is_seeder=True
    )

    by_other = await browser.request("PUT", _status(seeder.id), json=INACTIVE, csrf=True)
    by_itself = await seed_device.request("PUT", _status(seeder.id), json=INACTIVE, csrf=True)

    assert_error(by_other, 409, "ACCOUNT_SEEDER_PROTECTED")
    assert_error(by_itself, 409, "ACCOUNT_SEEDER_PROTECTED")
    assert (await reload_user(audit_db, seeder.id)).is_active is True
    assert (await seed_device.me()).status_code == 200
    assert await audit_rows(audit_db) == []


async def test_the_last_active_administrator_cannot_be_deactivated(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S40] The only active system administrator cannot be deactivated (no Seeder)."""
    browser, me = await admin(audit_client, audit_db)
    await add_user(audit_db, email="retired@example.com", role="super_admin", is_active=False)

    response = await browser.request("PUT", _status(me.id), json=INACTIVE, csrf=True)

    assert_error(response, 409, "ACCOUNT_LAST_ADMIN")
    assert (await reload_user(audit_db, me.id)).is_active is True
    assert (await browser.me()).status_code == 200


async def test_deactivating_oneself_signs_this_device_out(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S42] Deactivating oneself signs this device out at once."""
    browser, me = await admin(audit_client, audit_db)
    await add_user(audit_db, email="other-admin@example.com", role="super_admin")

    response = await browser.request("PUT", _status(me.id), json=INACTIVE, csrf=True)

    assert response.status_code == 200, response.text
    assert response.json()["data"]["thisDeviceSignedOut"] is True
    assert browser.cookies == {}
    assert (await reload_user(audit_db, me.id)).is_active is False
    (row,) = await audit_rows(audit_db, me.id)
    assert (row.action, row.actor_user_id, row.actor_role) == (
        "user.deactivated",
        me.id,
        "super_admin",
    )


async def test_a_demoted_administrator_cannot_deactivate_anyone(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S07] A demoted administrator's deactivation is refused; B stays active."""
    browser, me = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="bee@example.com")
    await set_user(audit_db, me.id, role="user")

    response = await browser.request("PUT", _status(b.id), json=INACTIVE, csrf=True)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert (await reload_user(audit_db, b.id)).is_active is True


async def test_a_failed_audit_write_rolls_the_deactivation_back(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S53] When the record cannot be written, the deactivation fails; B stays active."""
    browser, _ = await admin(audit_client, audit_db)
    device, b = await signed_in(audit_client, audit_db, email="bee@example.com")

    async with refused_audit_writes(audit_db):
        response = await browser.request("PUT", _status(b.id), json=INACTIVE, csrf=True)

    assert_error(response, 500, "INTERNAL_ERROR")
    stored = await reload_user(audit_db, b.id)
    assert (stored.is_active, stored.credential_version) == (True, b.credential_version)
    assert all(s.revoked_at is None for s in await sessions_of(audit_db, b.id))
    assert (await device.me()).status_code == 200
    assert await audit_rows(audit_db) == []


@pytest.mark.parametrize(
    "body", [{"status": "deleted"}, {}, {"status": "inactive", "reason": "x"}, {"status": None}]
)
async def test_an_invalid_body_is_422(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, body: dict
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="bee@example.com")

    response = await browser.request("PUT", _status(b.id), json=body, csrf=True)

    assert_error(response, 422, "VALIDATION_FAILED")
    assert (await reload_user(audit_db, b.id)).is_active is True


async def test_an_unknown_or_anonymised_account_is_not_found(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    gone = await add_user(audit_db, email="gone@example.com", anonymized=True)

    for target in (gone.id, uuid.uuid4()):
        response = await browser.request("PUT", _status(target), json=INACTIVE, csrf=True)
        assert_error(response, 404, "NOT_FOUND")
