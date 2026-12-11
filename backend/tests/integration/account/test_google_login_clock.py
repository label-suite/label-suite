"""``GoogleLoginService`` signs and checks its flow expiry with the injected clock (both tiers).

Spec ``account-login``. Split from ``tests/unit/account/test_google_flow_clock.py``: the
service always builds the real account write gate on its session, which accepts only a
real ``AsyncSession`` (issue #1017). Neither path reaches the database or the session
service.
"""

import json
import secrets
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.config import Settings
from app.core.cookies import OIDC_FLOW_MAX_AGE
from app.core.tokens import TokenKeys, sign_payload, verify_payload
from app.modules.account.service import GoogleFlowInvalidError, GoogleLoginService, GoogleOidcFlow
from app.modules.account.service.session import SessionService, SourceInfo
from tests.conftest import TEST_AUTH_SECRET, make_test_settings
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI

pytestmark = pytest.mark.integration

FLOW_KEY = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET)).oidc_flow
ISSUED_AT = datetime(2030, 1, 1, 12, 0, 0, 900_000, tzinfo=UTC)
ISSUED_S = int(ISSUED_AT.timestamp())


@pytest.fixture
async def db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session


def _at(seconds_after: int) -> datetime:
    return datetime.fromtimestamp(ISSUED_S + seconds_after + 0.1, tz=UTC)


def _flow(tmp_path: Path, now: datetime) -> GoogleOidcFlow:
    settings = make_test_settings(tmp_path)
    settings = Settings.model_validate(
        settings.model_copy(
            update={
                "google_client_id": CLIENT_ID,
                "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
                "google_redirect_uri": REDIRECT_URI,
            }
        ).model_dump()
    )
    return GoogleOidcFlow(settings, FLOW_KEY, clock=lambda: now)


def _service(db: AsyncSession, tmp_path: Path, now: datetime) -> GoogleLoginService:
    # The session service is never reached by these paths.
    return GoogleLoginService(db, cast(SessionService, None), _flow(tmp_path, now))


def _cookie(exp: int) -> str:
    payload = {"state": "s", "nonce": "n", "verifier": "v", "exp": exp}
    return sign_payload(FLOW_KEY, json.dumps(payload))


async def test_begin_signs_an_expiry_from_the_injected_clock(
    db: AsyncSession, tmp_path: Path
) -> None:
    started = await _service(db, tmp_path, ISSUED_AT).begin()

    payload = verify_payload(FLOW_KEY, started.flow_cookie)
    assert payload is not None
    data: dict[str, Any] = json.loads(payload)
    assert data["exp"] == ISSUED_S + OIDC_FLOW_MAX_AGE


async def test_complete_rejects_an_expired_flow_before_calling_google(
    db: AsyncSession, tmp_path: Path
) -> None:
    service = _service(db, tmp_path, _at(OIDC_FLOW_MAX_AGE))
    cookie = _cookie(ISSUED_S + OIDC_FLOW_MAX_AGE)

    with pytest.raises(GoogleFlowInvalidError):
        await service.complete("code", "s", cookie, cast(SourceInfo, None), ISSUED_AT)
