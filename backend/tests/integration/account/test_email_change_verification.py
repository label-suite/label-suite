"""Integration tests for ``POST /api/v1/email-change-verifications``.

Spec ``account-email-change`` (valid link, unusable link, another account's browser),
``login-session`` and ``password-reset``.

The production app: links are submitted through the real endpoint on ``registration_app``
(mail configured, ``PublishSpy`` catching the mail) or written straight to the table when
the app under test has no mail service. Each ``Browser`` is one device. Every refused
link is checked for what it left unchanged: the Email, the credential version, the
sessions and the pending change.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from app.modules.account.repository import EmailChangeRequestRepository
from tests.factories.accounts import PLAIN, add_password_link, add_user, reload_user, sessions_of
from tests.support.browser import SESSION_COOKIES, Browser, cleared
from tests.support.email_change import (
    VERIFICATIONS_PATH,
    add_pending,
    mailed_token,
    pending_of,
    resend,
    rewind,
    submit,
    verify,
)
from tests.support.locked import locked
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, set_user, signed_in

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
UNUSABLE = ("ACCOUNT_LINK_UNUSABLE", "This link can no longer be used. Please request a new one.")


async def _pending(
    client: httpx.AsyncClient, db: AsyncSession, publish: PublishSpy, new: str = NEW
) -> tuple[Browser, User, str]:
    """Sign Amy in, submit ``new`` and return the device, the account and the link token."""
    browser, user = await signed_in(client, db, email=EMAIL)
    assert (await submit(browser, new)).status_code == 201
    return browser, user, mailed_token(publish)


async def _sign_in_code(client: httpx.AsyncClient, email: str) -> int:
    return (await Browser(client).sign_in(email, PLAIN)).status_code


async def _snapshot(db: AsyncSession, user_id: Any) -> tuple[str, int, list[Any]]:
    """The Email, the credential version and each session's ``revoked_at``."""
    user = await reload_user(db, user_id)
    return (
        user.email,
        user.credential_version,
        [s.revoked_at for s in await sessions_of(db, user_id)],
    )


def _assert_unusable(response: httpx.Response) -> None:
    body = assert_error(response, 400, UNUSABLE[0])
    assert body["message"] == UNUSABLE[1]
    assert "set-cookie" not in response.headers


# --- 點有效的驗證連結換成新 Email ---------------------------------------------------------


async def test_01_04_s23_a_valid_link_changes_the_email_once(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S23] 204 without a body; the new Email signs in, the old one does not."""
    _, user, token = await _pending(registration_client, account_db, publish)
    version = user.credential_version

    response = await verify(registration_client, token)

    assert response.status_code == 204
    assert response.content == b""
    changed = await reload_user(account_db, user.id)
    assert (changed.email, changed.credential_version) == (NEW, version + 1)
    assert await pending_of(account_db, user.id) is None
    assert await _sign_in_code(registration_client, NEW) == 201
    assert await _sign_in_code(registration_client, EMAIL) == 401
    _assert_unusable(await verify(registration_client, token))


async def test_01_04_s24_01_05_s15_every_device_of_the_account_is_signed_out(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S24][01-05-S15] Both devices answer 401 next; no session is a logout."""
    device_a, user, token = await _pending(registration_client, account_db, publish)
    device_b = Browser(registration_client)
    assert (await device_b.sign_in(EMAIL)).status_code == 201

    assert (await verify(device_a, token)).status_code == 204

    for device in (device_a, device_b):
        assert_error(await device.me(), 401, "AUTH_REQUIRED")
    assert_error(await device_b.refresh(), 401, "ACCOUNT_SESSION_INVALID")
    sessions = await sessions_of(account_db, user.id)
    assert len(sessions) == 2
    assert all(s.revoked_at is not None and s.logged_out_at is None for s in sessions)


async def test_01_04_s76_this_devices_cookies_are_cleared_when_it_is_the_account(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S76] The device signed in as the changed account gets its three cookies cleared."""
    device, _, token = await _pending(registration_client, account_db, publish)

    response = await verify(device, token)

    assert response.status_code == 204
    assert cleared(response) == set(SESSION_COOKIES)


async def test_01_04_s132_another_accounts_browser_keeps_its_sign_in(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S132] A browser signed in as another account: no Set-Cookie, still signed in."""
    _, user, token = await _pending(registration_client, account_db, publish)
    other, other_user = await signed_in(registration_client, account_db, email="bob@example.com")

    response = await verify(other, token)

    assert response.status_code == 204
    assert "set-cookie" not in response.headers
    assert (await other.me()).status_code == 200
    assert [s.revoked_at for s in await sessions_of(account_db, other_user.id)] == [None]
    assert (await reload_user(account_db, user.id)).email == NEW


async def test_a_signed_out_browser_changes_the_email_without_touching_cookies(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    _, user, token = await _pending(registration_client, account_db, publish)

    response = await verify(Browser(registration_client), token)

    assert response.status_code == 204
    assert "set-cookie" not in response.headers
    assert (await reload_user(account_db, user.id)).email == NEW


async def test_01_04_s87_unused_password_links_stop_working(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S87] A reset link requested earlier is unusable after the change."""
    _, user, token = await _pending(registration_client, account_db, publish)
    link = await add_password_link(account_db, user)

    assert (await verify(registration_client, token)).status_code == 204

    check = await registration_client.post("/api/v1/password-link-checks", json={"token": link})
    assert_error(check, 400, "ACCOUNT_LINK_UNUSABLE")


async def test_01_04_s28_a_mailed_link_works_after_the_mail_service_is_removed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S28] An app without a mail service still takes a link mailed earlier."""
    device, user = await signed_in(client, account_db, email=EMAIL)
    token = await add_pending(account_db, user.id, NEW)

    response = await verify(device, token)

    assert response.status_code == 204
    assert (await reload_user(account_db, user.id)).email == NEW
    assert_error(await device.me(), 401, "AUTH_REQUIRED")


# --- 驗證連結不能用時顯示不分原因的失效面板 -------------------------------------------------


async def test_01_04_s32_s34_a_replaced_link_answers_like_an_unknown_one(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S32][01-04-S34] A replaced link and an unknown one: the same 400."""
    browser, user, first = await _pending(registration_client, account_db, publish)
    assert (await submit(browser, "second@example.com")).status_code == 201
    before = await _snapshot(account_db, user.id)

    replaced = await verify(registration_client, first)
    unknown = await verify(registration_client, "no-such-link-value")

    _assert_unusable(replaced)
    _assert_unusable(unknown)
    assert await _snapshot(account_db, user.id) == before
    row = await pending_of(account_db, user.id)
    assert row is not None
    assert row.pending_email == "second@example.com"


async def test_01_04_s80_a_resent_link_ends_the_previous_one(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S80] After a resend the previous mail's link is unusable; the new one works."""
    browser, user, first = await _pending(registration_client, account_db, publish)
    await rewind(account_db, user.id, timedelta(seconds=61))
    assert (await resend(browser)).status_code == 201
    second = mailed_token(publish)

    _assert_unusable(await verify(registration_client, first))
    assert (await verify(registration_client, second)).status_code == 204


async def test_01_04_s33_an_expired_link_is_unusable(
    registration_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S33] A link past its 30 minutes: 400, nothing changed, the row still there."""
    _, user = await signed_in(registration_client, account_db, email=EMAIL)
    sent = datetime.now(UTC) - timedelta(minutes=31)
    token = await add_pending(account_db, user.id, NEW, sent_at=sent)
    before = await _snapshot(account_db, user.id)

    _assert_unusable(await verify(registration_client, token))

    assert await _snapshot(account_db, user.id) == before
    assert await pending_of(account_db, user.id) is not None


async def test_01_04_s78_a_new_email_taken_meanwhile_is_unusable(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S78] Another account took the new Email after the submit: 400, nothing changed."""
    _, user, token = await _pending(registration_client, account_db, publish)
    await add_user(account_db, email=NEW)
    before = await _snapshot(account_db, user.id)

    _assert_unusable(await verify(registration_client, token))

    assert await _snapshot(account_db, user.id) == before
    assert await pending_of(account_db, user.id) is not None


async def test_01_04_s135_of_two_accounts_changing_to_one_email_the_first_click_wins(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S135] Both wait for the same Email; the first link wins, the second is 400."""
    _, amy, amy_token = await _pending(registration_client, account_db, publish)
    bob_device, bob = await signed_in(registration_client, account_db, email="bob@example.com")
    assert (await submit(bob_device, NEW)).status_code == 201
    bob_token = mailed_token(publish)

    assert (await verify(registration_client, amy_token)).status_code == 204
    before = await _snapshot(account_db, bob.id)
    _assert_unusable(await verify(registration_client, bob_token))

    assert (await reload_user(account_db, amy.id)).email == NEW
    assert await _snapshot(account_db, bob.id) == before
    assert before[0] == "bob@example.com"


@pytest.mark.parametrize("state", ["inactive", "anonymized"])
async def test_01_04_s79_an_inactive_or_anonymised_account_cannot_change(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    state: str,
) -> None:
    """[01-04-S79] Deactivated or anonymised after the submit: 400, nothing changed."""
    _, user, token = await _pending(registration_client, account_db, publish)
    if state == "inactive":
        await set_user(account_db, user.id, is_active=False)
    else:
        await set_user(account_db, user.id, anonymized_at=datetime.now(UTC))
    before = await _snapshot(account_db, user.id)

    _assert_unusable(await verify(registration_client, token))

    assert await _snapshot(account_db, user.id) == before
    assert await pending_of(account_db, user.id) is not None


async def test_01_04_s89_an_administrators_change_cancels_the_pending_one(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[01-04-S89] The user half: the Email changed and the change cancelled in one transaction."""
    _, user, token = await _pending(registration_client, account_db, publish)
    await account_db.execute(
        update(User).where(User.id == user.id).values(email="admin-set@example.com")
    )
    await EmailChangeRequestRepository(account_db).delete_for_user(await locked(account_db, user))
    await account_db.commit()

    _assert_unusable(await verify(registration_client, token))

    assert (await reload_user(account_db, user.id)).email == "admin-set@example.com"


@pytest.mark.parametrize(
    "body",
    [{}, {"token": ""}, {"token": "x" * 513}, {"token": "abc", "userId": "x"}],
    ids=["missing", "empty", "too-long", "undeclared"],
)
async def test_a_malformed_body_is_422(
    registration_client: httpx.AsyncClient, body: dict[str, Any]
) -> None:
    response = await registration_client.post(VERIFICATIONS_PATH, json=body)

    assert_error(response, 422, "VALIDATION_FAILED")


async def test_a_signed_in_browser_needs_no_csrf_header(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """Spec ``csrf-protection``: the landing page posts with the cookies but no CSRF header."""
    device, _, token = await _pending(registration_client, account_db, publish)

    response = await device.request("POST", VERIFICATIONS_PATH, json={"token": token}, csrf=False)

    assert response.status_code == 204
