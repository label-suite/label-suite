"""Unit tests for the sign-in lockout's Redis database and key (login-state-security 2.1).

Design D3: the failure counts live in database 2 of ``REDIS_URL``
(``Settings.lockout_redis_url``), and the count keys are HMACs under a fourth purpose
key, ``TokenKeys.lockout``, derived from ``AUTH_SECRET`` like the other three.
"""

import secrets
from pathlib import Path

import pytest
from pydantic import SecretStr

from app.core.config import Settings, load_settings
from app.core.config_shapes import with_redis_database
from app.core.tokens import TokenKeys
from tests.unit.test_config import ENV_VARS, VALID_ORIGIN


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """Start every test from an empty settings environment inside ``tmp_path``."""
    for name in ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", VALID_ORIGIN)


@pytest.mark.parametrize(
    ("redis_url", "expected"),
    [
        ("", "redis://localhost:6379/2"),
        ("redis://redis:6379", "redis://redis:6379/2"),
        ("redis://redis:6379/", "redis://redis:6379/2"),
        ("redis://:pw@redis:6379/", "redis://:pw@redis:6379/2"),
        (
            "rediss://user:pw@redis.example.test:6380?ssl_cert_reqs=required",
            "rediss://user:pw@redis.example.test:6380/2?ssl_cert_reqs=required",
        ),
    ],
    ids=["default", "no_path", "bare_slash", "password", "tls_and_query"],
)
def test_the_lockout_uses_database_two_of_redis_url(
    monkeypatch: pytest.MonkeyPatch, redis_url: str, expected: str
) -> None:
    monkeypatch.setenv("REDIS_URL", redis_url)

    settings = load_settings(Settings)

    assert settings.lockout_redis_url() == expected


def test_a_database_number_already_in_the_url_is_replaced_by_two() -> None:
    assert with_redis_database("redis://:pw@redis:6379/5?x=1", 2) == "redis://:pw@redis:6379/2?x=1"


def test_the_four_keys_differ_from_each_other_and_from_the_secret() -> None:
    raw = secrets.token_urlsafe(48)
    keys = TokenKeys.derive(SecretStr(raw))

    all_keys = {keys.access, keys.csrf, keys.oidc_flow, keys.lockout}
    assert len(all_keys) == 4
    assert raw.encode() not in all_keys
    assert len(keys.lockout) == 32


def test_the_lockout_key_is_stable_for_one_secret() -> None:
    raw = secrets.token_urlsafe(48)

    assert TokenKeys.derive(SecretStr(raw)).lockout == TokenKeys.derive(SecretStr(raw)).lockout


def test_the_lockout_key_is_not_shown_in_repr() -> None:
    keys = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))

    assert keys.lockout.hex() not in repr(keys)
    assert repr(keys.lockout) not in repr(keys)
