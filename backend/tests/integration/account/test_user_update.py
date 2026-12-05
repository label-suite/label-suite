"""Integration tests for ``updateUser``: what a save changes and records (spec 06-01, task 3.1).

Through the production app on the test database. The protection rules, the error
messages in both languages and the refusals are in ``test_user_update_rules.py``; the
effects of an Email change on sessions, links and pending changes are in
``test_user_update_email.py``.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user, reload_user
from tests.support.browser import Browser
from tests.support.profile import assert_error, signed_in
from tests.support.users import USERS_PATH, admin, audit_rows, user_path

pytestmark = pytest.mark.integration


def _body(name: str = "Ann Lin", email: str = "ann@example.com", role: str = "user") -> dict:
    return {"name": name, "email": email, "role": role}


async def test_a_new_name_is_saved_and_recorded_once(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S30] A new name is saved, shown in the list and recorded once."""
    browser, me = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="ann@example.com", name="Ann")

    response = await browser.request(
        "PUT", user_path(target.id), json=_body(name="  Ann Lin  "), csrf=True
    )

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert set(data) == {"user", "thisDeviceSignedOut"}
    assert (data["user"]["name"], data["thisDeviceSignedOut"]) == ("Ann Lin", False)
    listed = await browser.request("GET", USERS_PATH, params={"q": "ann lin"})
    assert [item["id"] for item in listed.json()["data"]["items"]] == [str(target.id)]
    (row,) = await audit_rows(audit_db, target.id)
    assert (row.action, row.actor_user_id, row.actor_role) == ("user.updated", me.id, "super_admin")
    assert row.payload_summary == {
        "changes": {"name": {"from": None, "to": None}},
        "details": {},
        "pii": {"changes": {"name": ["from", "to"]}, "details": []},
    }
    assert row.pii_values == {"changes": {"name": {"from": "Ann", "to": "Ann Lin"}}, "details": {}}


async def test_a_member_made_administrator_reaches_the_page_on_the_next_request(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S32] A platform member made a system administrator reaches the page next time."""
    browser, me = await admin(audit_client, audit_db)
    member_device, member = await signed_in(audit_client, audit_db, email="bee@example.com")
    assert (await member_device.request("GET", USERS_PATH)).status_code == 403

    response = await browser.request(
        "PUT",
        user_path(member.id),
        json=_body(name=member.name, email=member.email, role="super_admin"),
        csrf=True,
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["user"]["role"] == "super_admin"
    assert (await member_device.request("GET", USERS_PATH)).status_code == 200
    (row,) = await audit_rows(audit_db, member.id)
    assert (row.action, row.actor_user_id, row.actor_role) == (
        "user.role_changed",
        me.id,
        "super_admin",
    )
    assert row.payload_summary["changes"] == {"role": {"from": "user", "to": "super_admin"}}


async def test_saving_without_any_change_records_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    version = target.credential_version

    response = await browser.request(
        "PUT", user_path(target.id), json=_body(email="ANN@Example.com"), csrf=True
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["thisDeviceSignedOut"] is False
    assert await audit_rows(audit_db) == []
    assert (await reload_user(audit_db, target.id)).credential_version == version


async def test_a_name_email_and_role_change_records_two_entries(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, me = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="ann@example.com", name="Ann")

    response = await browser.request(
        "PUT",
        user_path(target.id),
        json=_body(name="Ann Lin", email="ann.lin@example.com", role="super_admin"),
        csrf=True,
    )

    assert response.status_code == 200, response.text
    rows = await audit_rows(audit_db, target.id)
    assert [row.action for row in rows] == ["user.updated", "user.role_changed"]
    assert rows[0].payload_summary["changes"] == {
        "name": {"from": None, "to": None},
        "email": {"from": None, "to": None},
    }
    assert rows[0].pii_values == {
        "changes": {
            "name": {"from": "Ann", "to": "Ann Lin"},
            "email": {"from": "ann@example.com", "to": "ann.lin@example.com"},
        },
        "details": {},
    }
    assert "pii" not in rows[1].payload_summary and rows[1].pii_values is None
    assert {(row.actor_user_id, row.actor_role) for row in rows} == {(me.id, "super_admin")}
    stored = await reload_user(audit_db, target.id)
    assert (stored.name, stored.email, stored.role) == (
        "Ann Lin",
        "ann.lin@example.com",
        "super_admin",
    )


async def test_demoting_oneself_records_the_role_held_when_the_request_began(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, me = await admin(audit_client, audit_db)
    await add_user(audit_db, email="other-admin@example.com", role="super_admin")

    response = await browser.request(
        "PUT", user_path(me.id), json=_body(name=me.name, email=me.email), csrf=True
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["thisDeviceSignedOut"] is False
    assert_error(await browser.request("GET", USERS_PATH), 403, "PERMISSION_DENIED")
    assert (await browser.me()).status_code == 200
    (row,) = await audit_rows(audit_db, me.id)
    assert (row.action, row.actor_user_id, row.actor_role) == (
        "user.role_changed",
        me.id,
        "super_admin",
    )


async def test_changing_ones_own_email_signs_this_device_out(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Changing one's own Email clears this device's cookies and ends its session."""
    browser, me = await admin(audit_client, audit_db)
    other = Browser(audit_client)
    assert (await other.sign_in("admin@example.com")).status_code == 201

    response = await browser.request(
        "PUT",
        user_path(me.id),
        json=_body(name=me.name, email="root@example.com", role="super_admin"),
        csrf=True,
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["thisDeviceSignedOut"] is True
    assert browser.cookies == {}
    assert_error(await other.request("GET", USERS_PATH), 401, "AUTH_REQUIRED")
    assert (await Browser(audit_client).sign_in("root@example.com")).status_code == 201
