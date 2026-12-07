"""Unit tests for ``GoogleOidcFlow``, shared by Google sign-in and linking (system-design D3, T1).

The flow cookie carries its intent and, for a link, the account and session it was
started for; a cookie read for another intent is no flow at all, and a cookie from
before intents existed reads as a sign-in. Only the cookie handling and ``enabled`` run
here: nothing reaches Google, so no network boundary is replaced.
"""

import json
import secrets
import string
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.cookies import OIDC_FLOW_MAX_AGE
from app.core.tokens import TokenKeys, sign_payload, verify_payload
from app.modules.account.service import (
    CHANGE_STATE_PREFIX,
    GoogleFlowBinding,
    GoogleFlowInvalidError,
    GoogleOidcFlow,
    GoogleUnavailableError,
    display_email,
    recorded_email,
)
from tests.conftest import TEST_AUTH_SECRET, make_test_settings
from tests.support.google_oidc import CLIENT_ID, REDIRECT_URI

FLOW_KEY = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET)).oidc_flow
ISSUED_AT = datetime(2030, 1, 1, 12, 0, 0, 900_000, tzinfo=UTC)
ISSUED_S = int(ISSUED_AT.timestamp())
BINDING = GoogleFlowBinding(user_id=uuid.uuid4(), session_id=uuid.uuid4())
TOKEN_ALPHABET = set(string.ascii_letters + string.digits + "-_")


def _settings(tmp_path: Path, *, google: bool = True) -> Settings:
    settings = make_test_settings(tmp_path)
    if not google:
        return settings
    return settings.model_copy(
        update={
            "google_client_id": CLIENT_ID,
            "google_client_secret": SecretStr(secrets.token_urlsafe(24)),
            "google_redirect_uri": REDIRECT_URI,
        }
    )


def _flow(tmp_path: Path, now: datetime = ISSUED_AT, *, google: bool = True) -> GoogleOidcFlow:
    return GoogleOidcFlow(_settings(tmp_path, google=google), FLOW_KEY, clock=lambda: now)


def _payload(cookie: str) -> dict[str, Any]:
    raw = verify_payload(FLOW_KEY, cookie)
    assert raw is not None
    data: dict[str, Any] = json.loads(raw)
    return data


def _cookie(**fields: Any) -> str:
    payload = {"state": "s", "nonce": "n", "verifier": "v", "exp": ISSUED_S + 600, **fields}
    return sign_payload(FLOW_KEY, json.dumps(payload))


def test_enabled_follows_the_three_google_settings(tmp_path: Path) -> None:
    assert _flow(tmp_path).enabled is True
    assert _flow(tmp_path, google=False).enabled is False


async def test_beginning_without_google_is_unavailable(tmp_path: Path) -> None:
    with pytest.raises(GoogleUnavailableError):
        await _flow(tmp_path, google=False).begin("login")


async def test_a_sign_in_flow_carries_its_intent_and_a_plain_state(tmp_path: Path) -> None:
    started = await _flow(tmp_path).begin("login")

    data = _payload(started.flow_cookie)
    assert data["intent"] == "login"
    assert "userId" not in data and "sessionId" not in data
    assert not data["state"].startswith("link.")
    assert not data["state"].startswith("change.")
    assert data["exp"] == ISSUED_S + OIDC_FLOW_MAX_AGE
    assert f"state={data['state']}" in started.url


async def test_a_link_flow_carries_its_binding_and_a_link_state(tmp_path: Path) -> None:
    started = await _flow(tmp_path).begin("link", BINDING)

    data = _payload(started.flow_cookie)
    assert data["intent"] == "link"
    assert (data["userId"], data["sessionId"]) == (str(BINDING.user_id), str(BINDING.session_id))
    state: str = data["state"]
    assert state.startswith("link.")
    assert len(state) == 48
    assert set(state.removeprefix("link.")) <= TOKEN_ALPHABET
    assert data["exp"] == ISSUED_S + OIDC_FLOW_MAX_AGE


async def test_a_change_flow_carries_its_binding_and_a_change_state(tmp_path: Path) -> None:
    started = await _flow(tmp_path).begin("change", BINDING)

    data = _payload(started.flow_cookie)
    assert data["intent"] == "change"
    assert (data["userId"], data["sessionId"]) == (str(BINDING.user_id), str(BINDING.session_id))
    state: str = data["state"]
    assert state.startswith(CHANGE_STATE_PREFIX) and CHANGE_STATE_PREFIX == "change."
    assert len(state) == 50
    assert set(state.removeprefix("change.")) <= TOKEN_ALPHABET


@pytest.mark.parametrize(("intent", "binding"), [("change", None), ("login", BINDING)])
async def test_a_change_flow_needs_a_binding(
    tmp_path: Path, intent: str, binding: GoogleFlowBinding | None
) -> None:
    with pytest.raises(ValueError):
        await _flow(tmp_path).begin(intent, binding)  # type: ignore[arg-type]


def test_reading_returns_the_binding_of_a_link_cookie(tmp_path: Path) -> None:
    cookie = _cookie(intent="link", userId=str(BINDING.user_id), sessionId=str(BINDING.session_id))

    flow = _flow(tmp_path).read(cookie, "s", "link")

    assert flow.binding == BINDING


@pytest.mark.parametrize(
    ("fields", "intent"),
    [
        ({"intent": "link", "userId": str(BINDING.user_id), "sessionId": "x"}, "login"),
        ({"intent": "login"}, "link"),
        ({}, "link"),
        ({"intent": "link"}, "link"),
        ({"intent": "other"}, "login"),
        ({"intent": "login"}, "change"),
        ({}, "change"),
        (
            {
                "intent": "link",
                "userId": str(BINDING.user_id),
                "sessionId": str(BINDING.session_id),
            },
            "change",
        ),
        (
            {
                "intent": "change",
                "userId": str(BINDING.user_id),
                "sessionId": str(BINDING.session_id),
            },
            "login",
        ),
        (
            {
                "intent": "change",
                "userId": str(BINDING.user_id),
                "sessionId": str(BINDING.session_id),
            },
            "link",
        ),
        ({"intent": "change"}, "change"),
    ],
    ids=[
        "link-as-login",
        "login-as-link",
        "old-as-link",
        "link-without-binding",
        "unknown",
        "login-as-change",
        "old-as-change",
        "link-as-change",
        "change-as-login",
        "change-as-link",
        "change-without-binding",
    ],
)
def test_a_cookie_read_for_another_intent_is_no_flow(
    tmp_path: Path, fields: dict[str, Any], intent: str
) -> None:
    with pytest.raises(GoogleFlowInvalidError):
        _flow(tmp_path).read(_cookie(**fields), "s", intent)  # type: ignore[arg-type]


def test_an_old_cookie_without_an_intent_reads_as_a_sign_in(tmp_path: Path) -> None:
    flow = _flow(tmp_path).read(_cookie(), "s", "login")

    assert (flow.state, flow.binding) == ("s", None)


def test_a_cookie_is_readable_one_second_before_it_expires(tmp_path: Path) -> None:
    now = datetime.fromtimestamp(ISSUED_S + 599 + 0.1, tz=UTC)

    assert _flow(tmp_path, now).read(_cookie(), "s", "login").state == "s"


@pytest.mark.parametrize("after", [600, 601])
def test_a_cookie_is_no_flow_at_and_after_its_expiry(tmp_path: Path, after: int) -> None:
    now = datetime.fromtimestamp(ISSUED_S + after + 0.1, tz=UTC)

    with pytest.raises(GoogleFlowInvalidError):
        _flow(tmp_path, now).read(_cookie(), "s", "login")


def test_another_state_or_a_forged_cookie_is_no_flow(tmp_path: Path) -> None:
    flow = _flow(tmp_path)
    with pytest.raises(GoogleFlowInvalidError):
        flow.read(_cookie(), "other", "login")
    with pytest.raises(GoogleFlowInvalidError):
        flow.read(_cookie() + "x", "s", "login")
    with pytest.raises(GoogleFlowInvalidError):
        flow.read(None, "s", "login")


@pytest.mark.parametrize(
    ("reported", "shown"),
    [
        ("Amy.Work@Gmail.com", "amy.work@gmail.com"),
        ("  amy@example.com ", "amy@example.com"),
        ("a" * 242 + "@example.com", "a" * 242 + "@example.com"),
        ("a" * 243 + "@example.com", None),
        ("", None),
    ],
)
def test_the_display_email_is_normalised_and_none_when_too_long(
    reported: str, shown: str | None
) -> None:
    assert display_email(reported) == shown


def test_reading_returns_the_binding_of_a_change_cookie(tmp_path: Path) -> None:
    cookie = _cookie(
        intent="change", userId=str(BINDING.user_id), sessionId=str(BINDING.session_id)
    )

    assert _flow(tmp_path).read(cookie, "s", "change").binding == BINDING


@pytest.mark.parametrize(
    ("reported", "recorded"),
    [
        ("New.Name@Gmail.com", "new.name@gmail.com"),
        ("A" * 243 + "@example.com", "a" * 243 + "@example.com"),
        ("   ", "   "),
        ("a" * 1100, "a" * 1024),
    ],
    ids=["display", "too-long-to-display", "folds-to-empty", "truncated"],
)
def test_the_recorded_email_always_has_a_value(reported: str, recorded: str) -> None:
    assert recorded_email(reported) == recorded
