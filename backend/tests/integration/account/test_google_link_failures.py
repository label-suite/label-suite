"""Integration tests for a Google link that does not happen (spec ``google-account-link``).

Every failure of finishing a link answers the same ``400`` and clears only the flow
cookie; the account, the other account and every session stay as they were (01-04 Q20,
Q27). A flow cookie that is not this session's link flow never reaches Google. The two
write races of system-design D12 are shown here too: a link that another request
finished first is a ``400``, and a credential change between the read and the
conditional ``UPDATE`` is a ``409``, the latter on a directly built ``GoogleLinkService``
whose ``UserRepository`` lets a second connection write in between (design P-D4).
"""

import secrets
import uuid
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.auth import Principal
from app.core.cookies import OIDC_FLOW_COOKIE
from app.core.passwords import PasswordHasher
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.modules.account.service import (
    AccountUpdateConflictError,
    GoogleFlowBinding,
    GoogleLinkService,
    GoogleOidcFlow,
    ReauthLimitService,
    SessionService,
    SourceInfo,
)
from tests.conftest import TEST_AUTH_SECRET, make_test_settings
from tests.factories.accounts import PLAIN, add_user, reload_user, sessions_of
from tests.support.browser import Browser, cleared
from tests.support.clock import fake_utc_now
from tests.support.google_link import finish_link, link
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI, FakeGoogle
from tests.support.locked import locked
from tests.support.lockout import FakeLoginFailureStore
from tests.support.profile import assert_error, set_user, signed_in

pytestmark = pytest.mark.integration

EMAIL = "user@example.com"
FAILED = "Your Google account was not linked. Please try again."
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)


async def _failure(
    case: str, client: httpx.AsyncClient, db: AsyncSession, google: FakeGoogle, a: Browser
) -> httpx.Response:
    """Prepare ``case`` on device ``a`` and finish the link; return the response."""
    _, state = await link(a, google)
    if case == "no cookie":
        a.cookies.pop(OIDC_FLOW_COOKIE)
    elif case == "forged cookie":
        a.cookies[OIDC_FLOW_COOKIE] = a.cookies[OIDC_FLOW_COOKIE][:-2] + "xx"
    elif case == "sign-in cookie":
        started = await a.request("GET", "/api/v1/google-authorization")
        state = google.remember(started.json()["data"]["authorizationUrl"])["state"]
    elif case == "other state":
        state = "link." + secrets.token_urlsafe(32)
    elif case == "other session":
        other = Browser(client)
        assert (await other.sign_in(EMAIL)).status_code == 201
        _, state = await link(other, google)
        a.cookies[OIDC_FLOW_COOKIE] = other.cookies[OIDC_FLOW_COOKIE]
    elif case == "google refuses":
        google.fail_exchange = True
    elif case == "linked elsewhere":
        await add_user(db, email="other@example.com", name="另一位", google_subject="google-sub-1")
    return await finish_link(a, state)


@pytest.mark.parametrize(
    ("case", "reaches_google"),
    [
        ("no cookie", False),
        ("forged cookie", False),
        ("sign-in cookie", False),
        ("other state", False),
        ("other session", False),
        ("google refuses", True),
        ("linked elsewhere", True),
    ],
)
async def test_01_04_s66_s67_s69_every_failure_answers_alike_and_changes_nothing(
    google_client: httpx.AsyncClient,
    account_db: AsyncSession,
    google: FakeGoogle,
    case: str,
    reaches_google: bool,
) -> None:
    """[01-04-S66][01-04-S67][01-04-S69] One 400 for every reason; both devices stay in."""
    device_a, user = await signed_in(google_client, account_db)
    device_b = Browser(google_client)
    assert (await device_b.sign_in(EMAIL)).status_code == 201

    response = await _failure(case, google_client, account_db, google, device_a)

    body = assert_error(response, 400, "ACCOUNT_GOOGLE_LINK_FAILED")
    assert body["message"] == FAILED
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert bool(google.exchanges) is reaches_google
    for leaked in ("other@example.com", "另一位", "google-sub-1"):
        assert leaked not in response.text
    stored = await reload_user(account_db, user.id)
    assert (stored.google_subject, stored.credential_version) == (None, 0)
    assert stored.hashed_password is not None
    assert (await device_a.me()).status_code == 200
    assert (await device_b.me()).status_code == 200
    assert (await Browser(google_client).sign_in(EMAIL, PLAIN)).status_code == 201


async def test_01_04_s69_the_other_account_keeps_its_google_link(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S69] A Google account linked elsewhere stays linked there."""
    device, _ = await signed_in(google_client, account_db)
    other = await add_user(account_db, email="other@example.com", google_subject="google-sub-1")
    _, state = await link(device, google)

    response = await finish_link(device, state)

    assert_error(response, 400, "ACCOUNT_GOOGLE_LINK_FAILED")
    kept = await reload_user(account_db, other.id)
    assert (kept.google_subject, kept.credential_version) == ("google-sub-1", 0)


async def test_a_link_finished_elsewhere_first_is_a_400(
    google_client: httpx.AsyncClient, account_db: AsyncSession, google: FakeGoogle
) -> None:
    device, user = await signed_in(google_client, account_db)
    _, state = await link(device, google)
    await set_user(account_db, user.id, google_subject="google-sub-other")

    response = await finish_link(device, state)

    assert_error(response, 400, "ACCOUNT_GOOGLE_LINK_FAILED")
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    stored = await reload_user(account_db, user.id)
    assert (stored.google_subject, stored.credential_version) == ("google-sub-other", 0)


class InterleavingUsers(UserRepository):
    """Reads the account, then lets another connection raise its credential version."""

    def __init__(self, session: AsyncSession, engine: AsyncEngine) -> None:
        super().__init__(session)
        self._engine = engine

    async def get_by_id(self, user_id: uuid.UUID, *, fresh: bool = False) -> User | None:
        """Return the account as read, after another request changed it underneath."""
        user = await super().get_by_id(user_id, fresh=fresh)
        async with self._engine.begin() as conn:
            await conn.execute(
                update(User)
                .where(User.id == user_id)
                .values(credential_version=User.credential_version + 1)
            )
        return user


def _google_flow(tmp_path: Path) -> GoogleOidcFlow:
    settings = make_test_settings(tmp_path).model_copy(
        update={
            "google_client_id": CLIENT_ID,
            "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
            "google_redirect_uri": REDIRECT_URI,
        }
    )
    return GoogleOidcFlow(settings, KEYS.oidc_flow)


async def test_01_04_s104_a_credential_change_before_the_update_is_a_conflict(
    account_db: AsyncSession, migrated_engine: AsyncEngine, google: FakeGoogle, tmp_path: Path
) -> None:
    """[01-04-S104] A write between the read and the link makes the link a 409."""
    user = await add_user(account_db)
    user_id, hashed = user.id, user.hashed_password
    sessions = SessionService(account_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    source = SourceInfo(address="203.0.113.7", user_agent="pytest")
    this = await sessions.start(await locked(account_db, user), source, T0)
    await sessions.start(await locked(account_db, user), source, T0)
    await account_db.commit()
    principal = Principal(user_id=user_id, session_id=this.session_id, role="user")
    flow = _google_flow(tmp_path)
    started = await flow.begin("link", GoogleFlowBinding(user_id, this.session_id))
    state = google.remember(started.url)["state"]
    reauth = ReauthLimitService(
        FakeLoginFailureStore(fake_utc_now), KEYS.reauth_limit, PasswordHasher()
    )
    service = GoogleLinkService(
        account_db,
        flow=flow,
        sessions=sessions,
        reauth=reauth,
        users=InterleavingUsers(account_db, migrated_engine),
    )

    with pytest.raises(AccountUpdateConflictError):
        await service.complete(principal, "4/c", state, started.flow_cookie, T0)
    await account_db.commit()

    account_db.expire_all()
    stored = await reload_user(account_db, user_id)
    assert (stored.google_subject, stored.google_email) == (None, None)
    assert stored.hashed_password == hashed
    assert stored.credential_version == 1
    assert all(s.revoked_at is None for s in await sessions_of(account_db, user_id))
