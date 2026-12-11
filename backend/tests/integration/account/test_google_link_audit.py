"""Integration tests for the audit record of a first Google link (spec ``google-account-link``).

A first link from the profile writes exactly one ``user.google_linked`` in the same
transaction as the link: the account is both actor and target, the time is the moment
the link finished, the previous Google Email is empty and the new one is what Google
reported, both personal data (system-design D3, D9). A link that does not happen writes
nothing, whether it fails with ``400``, loses a write race with ``409`` or hits the
unique Google link. The time is checked on a directly built ``GoogleLinkService`` so the
finishing moment can be injected; the rest goes through the real routes.
"""

import secrets
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.audit import AuditRecorder
from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.modules.account.repository.account_changes import ACCOUNT_CHANGE_ACTIONS
from app.modules.account.service import (
    AccountUpdateConflictError,
    GoogleFlowBinding,
    GoogleLinkFailedError,
    GoogleLinkService,
    GoogleOidcFlow,
    ReauthLimitService,
    SessionService,
    SourceInfo,
)
from app.modules.account.service.google_audit import google_link_entry
from tests.conftest import TEST_AUTH_SECRET, make_test_settings
from tests.factories.accounts import PLAIN, add_user, reload_user
from tests.support.browser import Browser
from tests.support.clock import fake_utc_now
from tests.support.google_link import (
    emails_of,
    finish_change,
    finish_link,
    google_records,
    link,
    start_change,
)
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle
from tests.support.locked import locked
from tests.support.lockout import FakeLoginFailureStore
from tests.support.profile import PROFILE_KEYS, assert_error, signed_in
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

EMAIL = "user@example.com"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
T0 = datetime(2026, 12, 7, 6, 32, 41, tzinfo=UTC)
CHANGE_URL = "/api/v1/current-password"


async def _google_sign_in(browser: Browser, google: FakeGoogle) -> httpx.Response:
    started = await browser.request("GET", "/api/v1/google-authorization")
    query = google.remember(started.json()["data"]["authorizationUrl"])
    body = {"code": "4/c", "state": query["state"]}
    return await browser.request("POST", "/api/v1/google-sessions", json=body)


async def test_01_04_s164_a_first_link_writes_one_linked_record(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S164] One ``user.google_linked``: the account itself, nothing before."""
    browser, user = await signed_in(google_client, audit_db, email="amy@example.com")
    _, state = await link(browser, google)
    google.email = "Amy.Work@Gmail.com"

    assert (await finish_link(browser, state)).status_code == 204

    (record,) = await google_records(audit_db)
    assert record.action == "user.google_linked"
    assert (record.actor_user_id, record.actor_role) == (user.id, "user")
    assert (record.target_type, record.target_id, record.task_id) == ("user", str(user.id), None)
    assert emails_of(record) == (None, "amy.work@gmail.com")
    assert record.payload_summary["pii"]["details"] == ["new_google_email"]
    assert record.payload_summary["details"]["new_google_email"] is None


def _google_flow(tmp_path: Path) -> GoogleOidcFlow:
    settings = make_test_settings(tmp_path).model_copy(
        update={
            "google_client_id": CLIENT_ID,
            "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
            "google_redirect_uri": REDIRECT_URI,
        }
    )
    return GoogleOidcFlow(settings, KEYS.oidc_flow)


async def _finish_directly(
    db: AsyncSession,
    tmp_path: Path,
    google: FakeGoogle,
    user: User,
    users: UserRepository | None = None,
    *,
    role: Literal["user", "super_admin"] = "user",
) -> None:
    """Start a link flow for ``user`` and finish it on a directly built service at ``T0``."""
    sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    source = SourceInfo(address="203.0.113.7", user_agent="pytest")
    this = await sessions.start(await locked(db, user), source, T0)
    await db.commit()
    principal = Principal(user_id=user.id, session_id=this.session_id, role=role)
    flow = _google_flow(tmp_path)
    started = await flow.begin("link", GoogleFlowBinding(user.id, this.session_id))
    state = google.remember(started.url)["state"]
    reauth = ReauthLimitService(
        FakeLoginFailureStore(fake_utc_now), KEYS.reauth_limit, PasswordHasher()
    )
    service = GoogleLinkService(db, flow=flow, sessions=sessions, reauth=reauth, users=users)
    await service.complete(principal, "4/c", state, started.flow_cookie, T0)


async def test_01_04_s164_the_record_is_dated_when_the_link_finished(
    audit_db: AsyncSession, google: FakeGoogle, tmp_path: Path
) -> None:
    """[01-04-S164] The record's time is the moment the link finished."""
    user = await add_user(audit_db, role="super_admin")

    await _finish_directly(audit_db, tmp_path, google, user, role="super_admin")

    (record,) = await google_records(audit_db, user.id)
    assert (record.occurred_at, record.actor_role) == (T0, "super_admin")


class InterleavingUsers(UserRepository):
    """Reads the account, then lets another connection write in before the link.

    ``raise_version`` raises the credential version (the link's conditional ``UPDATE``
    then misses); otherwise another account takes the Google account first, which
    the earlier lookup missed, so the link hits the unique Google link.
    """

    def __init__(self, session: AsyncSession, engine: AsyncEngine, *, raise_version: bool):
        super().__init__(session)
        self._engine = engine
        self._raise_version = raise_version

    async def get_by_id(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        user = await super().get_by_id(user_id, fresh=fresh)
        if not fresh:
            return user
        async with self._engine.begin() as conn:
            if self._raise_version:
                values = {"credential_version": User.credential_version + 1}
                await conn.execute(update(User).where(User.id == user_id).values(**values))
            else:
                await conn.execute(
                    update(User)
                    .where(User.email == "other@example.com")
                    .values(google_subject="google-sub-1")
                )
        return user


@pytest.mark.parametrize(
    ("raise_version", "error"),
    [(True, AccountUpdateConflictError), (False, GoogleLinkFailedError)],
    ids=["409-conflict", "unique-link"],
)
async def test_a_link_lost_to_a_concurrent_write_records_nothing(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    google: FakeGoogle,
    tmp_path: Path,
    raise_version: bool,
    error: type[Exception],
) -> None:
    user = await add_user(audit_db)
    user_id = user.id
    await add_user(audit_db, email="other@example.com")
    users = InterleavingUsers(audit_db, migrated_engine, raise_version=raise_version)

    with pytest.raises(error):
        await _finish_directly(audit_db, tmp_path, google, user, users)

    assert await google_records(audit_db) == []
    assert (await reload_user(audit_db, user_id)).google_subject is None


async def test_a_failed_link_records_nothing(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    browser, user = await signed_in(google_client, audit_db)
    await add_user(audit_db, email="other@example.com", google_subject="google-sub-1")
    _, state = await link(browser, google)

    assert_error(await finish_link(browser, state), 400, "ACCOUNT_GOOGLE_LINK_FAILED")

    assert await google_records(audit_db) == []
    assert (await reload_user(audit_db, user.id)).google_subject is None


async def test_01_05_s20_after_a_first_link_only_google_signs_in(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-05-S20] An account with a password, never linked: after linking, only Google."""
    browser, _ = await signed_in(google_client, audit_db)
    _, state = await link(browser, google)
    assert (await finish_link(browser, state)).status_code == 204

    password = await Browser(google_client).sign_in(EMAIL, PLAIN)
    with_google = Browser(google_client)
    response = await _google_sign_in(with_google, google)

    assert_error(password, 401, "ACCOUNT_INVALID_CREDENTIALS")
    assert response.status_code == 201
    profile = (await with_google.request("GET", "/api/v1/current-profile")).json()["data"]
    assert profile["hasPassword"] is False


# --- where the records never appear ------------------------------------------------------


async def _linked_then_changed(
    client: httpx.AsyncClient, db: AsyncSession, google: FakeGoogle
) -> tuple[Browser, User]:
    """Link ``first@gmail.com`` from the profile, set a password, change to ``second@...``.

    Returns the device signed in with the new Google account after the change, and the
    account.
    """
    browser, user = await signed_in(client, db)
    _, state = await link(browser, google)
    google.subject, google.email = "google-sub-first", "first@gmail.com"
    assert (await finish_link(browser, state)).status_code == 204
    with_first = Browser(client)
    assert (await _google_sign_in(with_first, google)).status_code == 201
    body = {"newPassword": "NewPass456"}
    first_password = await with_first.request("PUT", CHANGE_URL, json=body, csrf=True)
    assert first_password.status_code == 204
    started = await start_change(with_first, {"currentPassword": "NewPass456"})
    change_state = google.remember(started.json()["data"]["authorizationUrl"])["state"]
    google.subject, google.email = "google-sub-second", "second@gmail.com"
    assert (await finish_change(with_first, change_state)).status_code == 204
    with_second = Browser(client)
    assert (await _google_sign_in(with_second, google)).status_code == 201
    return with_second, user


async def test_01_04_s168_user_management_never_lists_a_link_or_a_change(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S168] The change history holds neither action nor either Google Email."""
    _, user = await _linked_then_changed(google_client, audit_db, google)
    assert [r.action for r in await google_records(audit_db, user.id)] == [
        "user.google_linked",
        "user.google_changed",
    ]
    admin_browser, _ = await admin(google_client, audit_db)

    response = await admin_browser.request("GET", user_path(user.id, "/account-changes"))

    assert response.status_code == 200
    assert all("google" not in item["action"] for item in response.json()["data"]["items"])
    for hidden in ("google_linked", "google_changed", "first@gmail.com", "second@gmail.com"):
        assert hidden not in response.text
    assert len(ACCOUNT_CHANGE_ACTIONS) == 7
    assert not set(ACCOUNT_CHANGE_ACTIONS) & {"user.google_linked", "user.google_changed"}


async def test_01_04_s169_the_profile_never_shows_an_earlier_google_email(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S169] Nine profile keys; the current Google Email only, never the earlier."""
    browser, _ = await _linked_then_changed(google_client, audit_db, google)

    response = await browser.request("GET", "/api/v1/current-profile")

    data = response.json()["data"]
    assert set(data) == PROFILE_KEYS
    assert data["googleEmail"] == "second@gmail.com"
    assert "first@gmail.com" not in response.text
    assert "google_linked" not in response.text and "google_changed" not in response.text


async def test_deleting_an_account_clears_the_emails_of_its_link_and_change_records(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec「帳號刪除時連結與更換紀錄的 Email 一併清除」; other records stay as they were."""
    other = await add_user(audit_db, email="other@example.com")
    other_entry = google_link_entry("user.google_linked", other.id, "user", None, "other@gmail.com")
    AuditRecorder(clock=lambda: T0).record(audit_db, other_entry)
    await audit_db.commit()
    _, user = await _linked_then_changed(google_client, audit_db, google)
    admin_browser, _ = await admin(google_client, audit_db)
    status = {"status": "inactive"}
    path = user_path(user.id, "/account-status")
    assert (await admin_browser.request("PUT", path, json=status, csrf=True)).status_code == 200

    response = await admin_browser.request("DELETE", user_path(user.id), csrf=True)

    assert response.status_code == 204
    records = await google_records(audit_db, user.id)
    assert [r.action for r in records] == ["user.google_linked", "user.google_changed"]
    assert all(r.pii_values is None for r in records)
    assert all(emails_of(r) == (None, None) for r in records)
    (kept,) = await google_records(audit_db, other.id)
    assert emails_of(kept) == (None, "other@gmail.com")
