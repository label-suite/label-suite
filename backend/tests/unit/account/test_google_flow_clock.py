"""The Google sign-in flow expiry follows the injected clock (spec ``account-login``).

The clock belongs to ``GoogleOidcFlow``, which ``GoogleLoginService`` uses for sign-in.
"""

import json
import secrets
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.cookies import OIDC_FLOW_MAX_AGE
from app.core.tokens import TokenKeys, sign_payload, verify_payload
from app.modules.account.service import GoogleFlowInvalidError, GoogleLoginService, GoogleOidcFlow
from app.modules.account.service.session import SessionService, SourceInfo
from tests.conftest import TEST_AUTH_SECRET, make_test_settings
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI

FLOW_KEY = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET)).oidc_flow
ISSUED_AT = datetime(2030, 1, 1, 12, 0, 0, 900_000, tzinfo=UTC)
ISSUED_S = int(ISSUED_AT.timestamp())


def _at(seconds_after: int) -> datetime:
    return datetime.fromtimestamp(ISSUED_S + seconds_after + 0.1, tz=UTC)


def _flow(tmp_path: Path, now: datetime, *, google: bool = False) -> GoogleOidcFlow:
    settings = make_test_settings(tmp_path)
    if google:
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


def _service(tmp_path: Path, now: datetime, *, google: bool = False) -> GoogleLoginService:
    # The database and session service are never reached by these paths.
    flow = _flow(tmp_path, now, google=google)
    return GoogleLoginService(cast(AsyncSession, None), cast(SessionService, None), flow)


def _cookie(exp: int) -> str:
    payload = {"state": "s", "nonce": "n", "verifier": "v", "exp": exp}
    return sign_payload(FLOW_KEY, json.dumps(payload))


def test_a_flow_issued_at_t_is_readable_one_second_before_it_expires(tmp_path: Path) -> None:
    cookie = _cookie(ISSUED_S + OIDC_FLOW_MAX_AGE)

    flow = _flow(tmp_path, _at(OIDC_FLOW_MAX_AGE - 1)).read(cookie, "s", "login")

    assert flow.state == "s"


@pytest.mark.parametrize("after", [OIDC_FLOW_MAX_AGE, OIDC_FLOW_MAX_AGE + 1])
def test_a_flow_is_invalid_at_and_after_its_expiry(tmp_path: Path, after: int) -> None:
    cookie = _cookie(ISSUED_S + OIDC_FLOW_MAX_AGE)

    with pytest.raises(GoogleFlowInvalidError):
        _flow(tmp_path, _at(after)).read(cookie, "s", "login")


async def test_begin_signs_an_expiry_from_the_injected_clock(tmp_path: Path) -> None:
    started = await _service(tmp_path, ISSUED_AT, google=True).begin()

    payload = verify_payload(FLOW_KEY, started.flow_cookie)
    assert payload is not None
    data: dict[str, Any] = json.loads(payload)
    assert data["exp"] == ISSUED_S + OIDC_FLOW_MAX_AGE


async def test_complete_rejects_an_expired_flow_before_calling_google(tmp_path: Path) -> None:
    service = _service(tmp_path, _at(OIDC_FLOW_MAX_AGE), google=True)
    cookie = _cookie(ISSUED_S + OIDC_FLOW_MAX_AGE)

    with pytest.raises(GoogleFlowInvalidError):
        await service.complete("code", "s", cookie, cast(SourceInfo, None), ISSUED_AT)
