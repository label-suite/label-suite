"""The Google sign-in flow expiry follows the injected clock (spec ``account-login``).

The clock belongs to ``GoogleOidcFlow``, which ``GoogleLoginService`` uses for sign-in.
The two cases that build ``GoogleLoginService`` need a real session for its account write
gate, so they run on both databases in
``tests/integration/account/test_google_login_clock.py``.
"""

import json
import secrets
from datetime import UTC, datetime
from pathlib import Path

import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.cookies import OIDC_FLOW_MAX_AGE
from app.core.tokens import TokenKeys, sign_payload
from app.modules.account.service import GoogleFlowInvalidError, GoogleOidcFlow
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
