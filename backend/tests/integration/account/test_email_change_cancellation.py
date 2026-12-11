"""Four account changes cancel the pending Email change (email-change design 9, 15).

Changing or first setting the password, setting one with a one-time link, linking Google
from the profile and the automatic link of a Google sign-in each delete the account's
pending Email change in their own transaction: afterwards the profile shows none and the
mailed verification link answers ``400 ACCOUNT_LINK_UNUSABLE`` with the Email unchanged.
A Google sign-in of an account already linked leaves it alone. When the change fails, or
a later step of its transaction does, the pending change and its link stay usable.

The real app with Google configured; ``FakeGoogle`` answers at the network boundary only.
A step failing after the cancellation is a ``SessionService`` subclass handed to a
directly built service (testing-agent-rules T6), and what is left is read back on a
second session after the service's own session has been rolled back.
"""

import secrets
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.repository import LockedAccount
from app.modules.account.service import (
    GoogleFlowBinding,
    GoogleLinkService,
    GoogleLoginService,
    GoogleOidcFlow,
    PasswordChangeService,
    PasswordLinkService,
    ReauthLimitService,
    SessionService,
    SourceInfo,
)
from tests.conftest import TEST_AUTH_SECRET, make_test_settings
from tests.factories.accounts import PLAIN, add_password_link, add_user, reload_user
from tests.support.browser import Browser
from tests.support.clock import fake_utc_now
from tests.support.email_change import add_pending, pending_of, verify
from tests.support.google_link import finish_link, link
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle
from tests.support.locked import locked
from tests.support.lockout import FakeLoginFailureStore
from tests.support.password_reset import CANDIDATE, redeem_link
from tests.support.profile import assert_error, set_user, signed_in

pytestmark = pytest.mark.integration

EMAIL = "user@example.com"
NEW = "new@example.com"
CHOSEN = "NewPass456"
CHANGE_PATH = "/api/v1/current-password"
PROFILE = "/api/v1/current-profile"
GOOGLE_AUTHORIZE = "/api/v1/google-authorization"
GOOGLE_SESSIONS = "/api/v1/google-sessions"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
SOURCE = SourceInfo(address="203.0.113.7", user_agent="pytest")


class RevocationFailedError(RuntimeError):
    """Raised by ``FailingSessions`` once the cancellation has been staged."""


class FailingSessions(SessionService):
    """A real ``SessionService`` whose two revocations fail, the last step of each change."""

    async def revoke_all_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
        """Fail before revoking anything."""
        raise RevocationFailedError

    async def revoke_all(self, account: LockedAccount, now: datetime) -> int:
        """Fail before revoking anything."""
        raise RevocationFailedError

    async def revoke_others_by_user_id(
        self, user_id: uuid.UUID, keep_session_id: uuid.UUID, now: datetime
    ) -> int:
        """Fail before revoking anything."""
        raise RevocationFailedError

    async def revoke_others(
        self, account: LockedAccount, keep_session_id: uuid.UUID, now: datetime
    ) -> int:
        """Fail before revoking anything."""
        raise RevocationFailedError


@pytest.fixture
async def reader(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """A second session on the same database, for reading back what was committed."""
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session


def _sessions(db: AsyncSession, cls: type[SessionService] = SessionService) -> SessionService:
    return cls(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


def _reauth() -> ReauthLimitService:
    return ReauthLimitService(
        FakeLoginFailureStore(fake_utc_now), KEYS.reauth_limit, PasswordHasher()
    )


def _google_flow(tmp_path: Path) -> GoogleOidcFlow:
    settings = make_test_settings(tmp_path).model_copy(
        update={
            "google_client_id": CLIENT_ID,
            "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
            "google_redirect_uri": REDIRECT_URI,
        }
    )
    return GoogleOidcFlow(settings, KEYS.oidc_flow)


async def _change_password(browser: Browser, body: dict[str, str]) -> httpx.Response:
    return await browser.request("PUT", CHANGE_PATH, json=body, csrf=True)


async def _google_sign_in(browser: Browser, google: FakeGoogle) -> httpx.Response:
    started = await browser.request("GET", GOOGLE_AUTHORIZE)
    assert started.status_code == 200, started.text
    state = google.remember(started.json()["data"]["authorizationUrl"])["state"]
    return await browser.request(
        "POST", GOOGLE_SESSIONS, json={"code": "4/test-code", "state": state}
    )


async def _pending_shown(browser: Browser) -> dict[str, Any] | None:
    response = await browser.request("GET", PROFILE)
    assert response.status_code == 200, response.text
    pending: dict[str, Any] | None = response.json()["data"]["pendingEmailChange"]
    return pending


async def _assert_cancelled(
    client: httpx.AsyncClient, db: AsyncSession, user: User, token: str
) -> None:
    """The row is gone and the mailed link is refused without changing the Email."""
    assert await pending_of(db, user.id) is None
    assert_error(await verify(client, token), 400, "ACCOUNT_LINK_UNUSABLE")
    assert (await reload_user(db, user.id)).email == EMAIL


async def _assert_still_usable(
    client: httpx.AsyncClient, db: AsyncSession, user: User, token: str
) -> None:
    """The row is still there and the mailed link switches the Email."""
    row = await pending_of(db, user.id)
    assert row is not None
    assert row.pending_email == NEW
    assert (await verify(client, token)).status_code == 204
    assert (await reload_user(db, user.id)).email == NEW


# --- the four changes cancel it ----------------------------------------------------------


async def test_01_04_s123_s126_changing_the_password_cancels_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S123][01-04-S126] Password changed: no pending change shown, the link refused."""
    browser, user = await signed_in(google_client, account_db)
    token = await add_pending(account_db, user.id, NEW)
    assert await _pending_shown(browser) is not None

    response = await _change_password(browser, {"currentPassword": PLAIN, "newPassword": CHOSEN})

    assert response.status_code == 204
    assert await _pending_shown(browser) is None
    await _assert_cancelled(google_client, account_db, user, token)


async def test_01_04_s124_setting_a_first_password_cancels_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-04-S124] Google-only account sets a first password: the pending change is gone."""
    browser, user = await signed_in(google_client, account_db, google_subject="google-sub-1")
    await set_user(account_db, user.id, hashed_password=None)
    token = await add_pending(account_db, user.id, NEW)

    response = await _change_password(browser, {"newPassword": CHOSEN})

    assert response.status_code == 204
    assert await _pending_shown(browser) is None
    await _assert_cancelled(google_client, account_db, user, token)


async def test_01_03_s54_setting_a_password_with_a_reset_link_cancels_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-03-S54] A reset link sets the password: the pending change and its link are gone."""
    user = await add_user(account_db, email=EMAIL)
    reset = await add_password_link(account_db, user)
    token = await add_pending(account_db, user.id, NEW)

    response = await redeem_link(google_client, reset)

    assert response.status_code == 200, response.text
    signed_again = Browser(google_client)
    assert (await signed_again.sign_in(EMAIL, CANDIDATE)).status_code == 201
    assert await _pending_shown(signed_again) is None
    await _assert_cancelled(google_client, account_db, user, token)


async def test_setting_a_password_with_an_invitee_link_cancels_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Spec ``password-reset``: the invitee link cancels it the same way as a reset link."""
    user = await add_user(account_db, email=EMAIL)
    invite = await add_password_link(account_db, user, purpose="invite")
    token = await add_pending(account_db, user.id, NEW)

    assert (await redeem_link(google_client, invite)).status_code == 200

    await _assert_cancelled(google_client, account_db, user, token)


async def test_01_04_s125_linking_google_cancels_the_pending_change(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S125] Google linked from the profile: the pending change and its link are gone."""
    browser, user = await signed_in(google_client, audit_db)
    token = await add_pending(audit_db, user.id, NEW)
    _, state = await link(browser, google)

    response = await finish_link(browser, state)

    assert response.status_code == 204, response.text
    signed_again = Browser(google_client)
    assert (await _google_sign_in(signed_again, google)).status_code == 201
    assert await _pending_shown(signed_again) is None
    await _assert_cancelled(google_client, audit_db, user, token)


async def test_the_automatic_link_of_a_google_sign_in_cancels_the_pending_change(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec ``account-login``: the first Google sign-in links the account and cancels it."""
    user = await add_user(audit_db, email=EMAIL)
    token = await add_pending(audit_db, user.id, NEW)
    browser = Browser(google_client)

    response = await _google_sign_in(browser, google)

    assert response.status_code == 201, response.text
    assert (await reload_user(audit_db, user.id)).google_subject == google.subject
    assert await _pending_shown(browser) is None
    await _assert_cancelled(google_client, audit_db, user, token)


async def test_a_google_sign_in_of_a_linked_account_keeps_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec ``account-login``: signing in with an already linked account cancels nothing."""
    user = await add_user(account_db, email=EMAIL, google_subject=google.subject)
    token = await add_pending(account_db, user.id, NEW)
    browser = Browser(google_client)

    response = await _google_sign_in(browser, google)

    assert response.status_code == 201, response.text
    assert (await _pending_shown(browser) or {}).get("email") == NEW
    await _assert_still_usable(google_client, account_db, user, token)


# --- a failed change keeps it ------------------------------------------------------------


async def test_a_wrong_current_password_keeps_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Spec ``account-password-change``: a refused change leaves the pending change usable."""
    browser, user = await signed_in(google_client, account_db)
    token = await add_pending(account_db, user.id, NEW)

    response = await _change_password(
        browser, {"currentPassword": "Wrong-Horse-7", "newPassword": CHOSEN}
    )

    assert_error(response, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    assert (await _pending_shown(browser) or {}).get("email") == NEW
    await _assert_still_usable(google_client, account_db, user, token)


async def test_an_expired_reset_link_keeps_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Spec ``password-reset``: an unusable link sets nothing and cancels nothing."""
    user = await add_user(account_db, email=EMAIL)
    expired = await add_password_link(
        account_db, user, created_at=datetime.now(UTC) - timedelta(hours=1)
    )
    token = await add_pending(account_db, user.id, NEW)

    response = await redeem_link(google_client, expired)

    assert_error(response, 400, "ACCOUNT_LINK_UNUSABLE")
    await _assert_still_usable(google_client, account_db, user, token)


async def test_a_failed_google_link_keeps_the_pending_change(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec ``google-account-link``: ``ACCOUNT_GOOGLE_LINK_FAILED`` cancels nothing."""
    browser, user = await signed_in(google_client, account_db)
    token = await add_pending(account_db, user.id, NEW)
    await add_user(account_db, email="other@example.com", google_subject=google.subject)
    _, state = await link(browser, google)

    response = await finish_link(browser, state)

    assert_error(response, 400, "ACCOUNT_GOOGLE_LINK_FAILED")
    assert (await _pending_shown(browser) or {}).get("email") == NEW
    await _assert_still_usable(google_client, account_db, user, token)


async def test_a_failure_after_the_password_change_keeps_the_pending_change(
    account_db: AsyncSession, reader: AsyncSession
) -> None:
    """The revocation fails after the cancellation: the whole change rolls back."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    session = await _sessions(account_db).start(
        await locked(account_db, user), SOURCE, datetime.now(UTC)
    )
    await account_db.commit()
    await add_pending(account_db, user_id, NEW)
    service = PasswordChangeService(
        account_db, sessions=_sessions(account_db, FailingSessions), reauth=_reauth()
    )
    principal = Principal(user_id=user_id, session_id=session.session_id, role="user")

    with pytest.raises(RevocationFailedError):
        await service.change(principal, PLAIN, CHOSEN, datetime.now(UTC))

    assert await pending_of(reader, user_id) is not None


async def test_a_failure_after_a_link_redemption_keeps_the_pending_change(
    account_db: AsyncSession, reader: AsyncSession
) -> None:
    """The revocation fails after the cancellation: the password, link and change stay."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    reset = await add_password_link(account_db, user)
    await add_pending(account_db, user_id, NEW)
    service = PasswordLinkService(account_db, sessions=_sessions(account_db, FailingSessions))

    with pytest.raises(RevocationFailedError):
        await service.redeem(reset, CANDIDATE, datetime.now(UTC))

    assert await pending_of(reader, user_id) is not None


async def test_a_failure_after_the_google_link_keeps_the_pending_change(
    account_db: AsyncSession, reader: AsyncSession, google: FakeGoogle, tmp_path: Path
) -> None:
    """The revocation fails after the cancellation: the link and the change roll back."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    session = await _sessions(account_db).start(
        await locked(account_db, user), SOURCE, datetime.now(UTC)
    )
    await account_db.commit()
    await add_pending(account_db, user_id, NEW)
    flow = _google_flow(tmp_path)
    started = await flow.begin("link", GoogleFlowBinding(user_id, session.session_id))
    state = google.remember(started.url)["state"]
    service = GoogleLinkService(
        account_db, flow=flow, sessions=_sessions(account_db, FailingSessions), reauth=_reauth()
    )
    principal = Principal(user_id=user_id, session_id=session.session_id, role="user")

    with pytest.raises(RevocationFailedError):
        await service.complete(principal, "4/c", state, started.flow_cookie, datetime.now(UTC))

    assert await pending_of(reader, user_id) is not None
    assert (await reload_user(reader, user_id)).google_subject is None


async def test_a_failure_after_the_automatic_google_link_keeps_the_pending_change(
    account_db: AsyncSession, reader: AsyncSession, google: FakeGoogle, tmp_path: Path
) -> None:
    """The revocation fails after the cancellation; the request's rollback keeps the row."""
    user = await add_user(account_db, email=EMAIL)
    user_id = user.id
    await add_pending(account_db, user_id, NEW)
    flow = _google_flow(tmp_path)
    started = await flow.begin("login")
    state = google.remember(started.url)["state"]
    service = GoogleLoginService(account_db, _sessions(account_db, FailingSessions), flow)

    with pytest.raises(RevocationFailedError):
        await service.complete("4/c", state, started.flow_cookie, SOURCE, datetime.now(UTC))
    await account_db.rollback()

    assert await pending_of(reader, user_id) is not None
    assert (await reload_user(reader, user_id)).google_subject is None
