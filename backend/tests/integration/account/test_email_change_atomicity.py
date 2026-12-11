"""The Email-change verification is one transaction (spec ``login-session``, D5, D6).

Spec ``login-session`` "換 Email 的各項後果全部生效或全部不生效": when a step fails, the
Email, the pending change and its link, the one-time password links and every session
stay as they were, and the same link works afterwards. No HTTP request can make the
session revocation fail, so ``EmailChangeVerificationService`` is built directly on the
test database with a ``SessionService`` subclass whose ``revoke_all`` raises, passed
through the constructor (testing-agent-rules T6); what follows is observed through the
real endpoints of the same app.
"""

import secrets
import uuid
from datetime import UTC, datetime

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.repository import LockedAccount
from app.modules.account.service import (
    EmailChangeVerificationService,
    SessionService,
)
from tests.factories.accounts import PLAIN, add_password_link, reload_user
from tests.support.authz import matrix_authorizer
from tests.support.browser import Browser
from tests.support.email_change import add_pending, pending_of, verify
from tests.support.profile import assert_error, signed_in

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))
EMAIL = "amy@example.com"
NEW = "new@example.com"


class RevocationFails(SessionService):
    """A ``SessionService`` whose ``revoke_all`` fails the way a lost database would."""

    async def revoke_all_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
        """Fail before revoking anything."""
        raise RuntimeError("revoke_all failed")

    async def revoke_all(self, account: LockedAccount, now: datetime) -> int:
        """Fail before revoking anything."""
        raise RuntimeError("revoke_all failed")


def _sessions(db: AsyncSession) -> SessionService:
    return SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)


async def _sign_in_code(client: httpx.AsyncClient, email: str) -> int:
    return (await Browser(client).sign_in(email, PLAIN)).status_code


async def test_a_failed_revocation_leaves_everything_as_it_was(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Revoking the sessions fails: the change rolls back, and the same link works later."""
    device_a, user = await signed_in(client, account_db, email=EMAIL)
    user_id, version = user.id, user.credential_version
    device_b = Browser(client)
    assert (await device_b.sign_in(EMAIL)).status_code == 201
    reset_link = await add_password_link(account_db, user)
    token = await add_pending(account_db, user_id, NEW)
    failing = RevocationFails(account_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    service = EmailChangeVerificationService(
        account_db, sessions=failing, authorizer=matrix_authorizer()
    )

    with pytest.raises(RuntimeError, match="revoke_all failed"):
        await service.verify(token, None, datetime.now(UTC))

    assert await _sign_in_code(client, EMAIL) == 201
    assert_error(await Browser(client).sign_in(NEW, PLAIN), 401, "ACCOUNT_INVALID_CREDENTIALS")
    for device in (device_a, device_b):
        assert (await device.me()).status_code == 200
    check = await client.post("/api/v1/password-link-checks", json={"token": reset_link})
    assert check.status_code == 200
    row = await pending_of(account_db, user_id)
    assert row is not None
    assert row.pending_email == NEW
    profile = await device_a.request("GET", "/api/v1/current-profile")
    assert profile.status_code == 200
    assert profile.json()["data"]["pendingEmailChange"]["email"] == NEW
    unchanged = await reload_user(account_db, user_id)
    assert (unchanged.email, unchanged.credential_version) == (EMAIL, version)

    response = await verify(client, token)

    assert response.status_code == 204
    assert (await reload_user(account_db, user_id)).email == NEW
