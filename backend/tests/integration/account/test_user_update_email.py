"""Integration tests for what an administrator's Email change does (spec 06-01, task 3.1).

In the same transaction as the new Email: every session of the account ends without a
logout time, the credential version rises, open password links are invalidated at the
service clock's time and a pending self-service Email change is cancelled. No
set-password mail is sent (clarification Q6). The link-invalidation time is checked on
the service with a fixed clock; everything else goes through the production app.
"""

from datetime import UTC, datetime

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import AccountPasswordToken
from app.modules.account.service import SessionService, UserAdminService
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_password_link, add_user, reload_user, sessions_of
from tests.support.browser import Browser
from tests.support.email_change import add_pending, pending_of, verify
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, signed_in
from tests.support.resend import FakeResend
from tests.support.users import USERS_PATH, admin, user_path

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))


def _body(name: str, email: str, role: str = "user") -> dict[str, str]:
    return {"name": name, "email": email, "role": role}


async def _links(db: AsyncSession, user_id: object) -> list[AccountPasswordToken]:
    result = await db.execute(
        select(AccountPasswordToken)
        .where(AccountPasswordToken.user_id == user_id)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def test_a_signed_in_account_must_sign_in_again_with_the_new_email(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S31] After the Email changes, B's next request is refused; B signs in anew."""
    browser, _ = await admin(audit_client, audit_db)
    device, b = await signed_in(audit_client, audit_db, email="bee@example.com", name="Bee")
    version = b.credential_version

    response = await browser.request(
        "PUT", user_path(b.id), json=_body("Bee", "bee.new@example.com"), csrf=True
    )

    assert response.status_code == 200, response.text
    assert response.json()["data"]["thisDeviceSignedOut"] is False
    assert_error(await device.me(), 401, "AUTH_REQUIRED")
    stored = await reload_user(audit_db, b.id)
    assert (stored.email, stored.credential_version) == ("bee.new@example.com", version + 1)
    assert (await Browser(audit_client).sign_in("bee@example.com")).status_code == 401
    assert (await Browser(audit_client).sign_in("bee.new@example.com")).status_code == 201


async def test_every_device_of_the_account_signs_in_again_and_none_is_a_logout(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[01-05-S18] An administrator's Email change ends every device; none is a logout."""
    browser, _ = await admin(audit_client, audit_db)
    phone, b = await signed_in(audit_client, audit_db, email="bee@example.com", name="Bee")
    laptop = Browser(audit_client)
    assert (await laptop.sign_in("bee@example.com")).status_code == 201

    response = await browser.request(
        "PUT", user_path(b.id), json=_body("Bee", "bee.new@example.com"), csrf=True
    )

    assert response.status_code == 200, response.text
    for device in (phone, laptop):
        assert_error(await device.me(), 401, "AUTH_REQUIRED")
        assert (await device.refresh()).status_code == 401
    sessions = await sessions_of(audit_db, b.id)
    assert len(sessions) == 2
    assert all(s.revoked_at is not None and s.logged_out_at is None for s in sessions)
    assert (await browser.request("GET", USERS_PATH)).status_code == 200


async def test_only_a_name_or_role_change_keeps_the_account_signed_in(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    device, b = await signed_in(audit_client, audit_db, email="bee@example.com", name="Bee")

    response = await browser.request(
        "PUT", user_path(b.id), json=_body("Bee Lin", "bee@example.com", "super_admin"), csrf=True
    )

    assert response.status_code == 200, response.text
    assert (await device.me()).status_code == 200
    assert all(s.revoked_at is None for s in await sessions_of(audit_db, b.id))


async def test_an_email_change_invalidates_open_password_links(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    invitee = await add_user(audit_db, email="new@example.com", name="New", plain=None)
    await add_password_link(audit_db, invitee, purpose="invite")

    response = await browser.request(
        "PUT", user_path(invitee.id), json=_body("New", "new2@example.com"), csrf=True
    )

    assert response.status_code == 200, response.text
    data = response.json()["data"]["user"]
    assert data["passwordSetupPending"] is True
    (link,) = await _links(audit_db, invitee.id)
    assert link.invalidated_at is not None and link.used_at is None


async def test_the_invalidation_time_comes_from_the_service_clock(audit_db: AsyncSession) -> None:
    actor = await add_user(audit_db, email="admin@example.com", role="super_admin")
    invitee = await add_user(audit_db, email="new@example.com", name="New", plain=None)
    await add_password_link(audit_db, invitee, purpose="invite")
    sessions = SessionService(audit_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    service = UserAdminService(
        audit_db, sessions=sessions, mail_configured=False, clock=lambda: NOW
    )
    principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")

    await service.update(principal, invitee.id, "New", "new2@example.com", "user")

    (link,) = await _links(audit_db, invitee.id)
    assert link.invalidated_at == NOW


async def test_changing_an_invitees_email_sends_no_mail(
    mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    publish: PublishSpy,
    resend: FakeResend,
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    invitee = await add_user(audit_db, email="new@example.com", name="New", plain=None)
    await add_password_link(audit_db, invitee, purpose="invite")

    response = await browser.request(
        "PUT", user_path(invitee.id), json=_body("New", "new2@example.com"), csrf=True
    )

    assert response.status_code == 200, response.text
    assert (publish.calls, resend.requests) == ([], [])
    (link,) = await _links(audit_db, invitee.id)
    assert link.invalidated_at is not None


async def test_an_email_change_cancels_the_pending_self_service_change(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[01-04-S89] The administrator's change cancels B's pending change; its link fails."""
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="bee@example.com", name="Bee")
    token = await add_pending(audit_db, b.id, "bee.self@example.com")

    response = await browser.request(
        "PUT", user_path(b.id), json=_body("Bee", "bee.admin@example.com"), csrf=True
    )

    assert response.status_code == 200, response.text
    assert await pending_of(audit_db, b.id) is None
    assert_error(await verify(audit_client, token), 400, "ACCOUNT_LINK_UNUSABLE")
    assert (await reload_user(audit_db, b.id)).email == "bee.admin@example.com"
