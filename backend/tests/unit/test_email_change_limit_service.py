"""Unit tests for ``EmailChangeLimitService``: five Email changes per account per hour (D10).

The service is built directly over ``FakeLoginFailureStore``; time moves with
``set_fake_now``, never by sleeping. The window is fixed: it starts at the first counted
change and lasts an hour, and a refused change is not counted (system-design T2).
"""

import hashlib
import hmac
import logging
import secrets
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import SecretStr

from app.core.auth import Principal
from app.core.errors import AppError
from app.core.passwords import PasswordHasher
from app.core.tokens import TokenKeys
from app.modules.account.service.email_change_limit import (
    EMAIL_CHANGE_LIMIT,
    KEY_PREFIX,
    EmailChangeLimitService,
)
from app.modules.account.service.errors import (
    CurrentPasswordInvalidError,
    EmailChangeLimitedError,
)
from app.modules.account.service.lockout import KEY_PREFIX as LOCKOUT_PREFIX
from app.modules.account.service.lockout import LoginLockoutService
from app.modules.account.service.reauth_limit import KEY_PREFIX as REAUTH_PREFIX
from app.modules.account.service.reauth_limit import ReauthLimitService
from tests.support.clock import fake_utc_now, set_fake_now
from tests.support.lockout import FakeLoginFailureStore

T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    set_fake_now(T0)
    yield
    set_fake_now(T0)


@pytest.fixture
def store() -> FakeLoginFailureStore:
    return FakeLoginFailureStore(fake_utc_now)


@pytest.fixture
def key() -> bytes:
    return secrets.token_bytes(32)


@pytest.fixture
def service(store: FakeLoginFailureStore, key: bytes) -> EmailChangeLimitService:
    return EmailChangeLimitService(store, key)


async def _admit(service: EmailChangeLimitService, user_id: uuid.UUID, times: int) -> None:
    for _ in range(times):
        await service.admit(user_id)


def test_the_limit_is_five_changes_in_a_one_hour_window() -> None:
    assert EMAIL_CHANGE_LIMIT.limit == 5
    assert EMAIL_CHANGE_LIMIT.window_seconds == 3600


def test_the_limited_error_is_a_429_without_retry_after() -> None:
    error = EmailChangeLimitedError()

    assert isinstance(error, AppError)
    assert (error.status_code, error.code, error.message_key) == (
        429,
        "ACCOUNT_EMAIL_CHANGE_LIMITED",
        "account.email_change_limited",
    )
    assert error.params == {}
    assert error.response_hook is None


async def test_five_changes_go_through_and_the_sixth_is_refused_uncounted(
    service: EmailChangeLimitService, store: FakeLoginFailureStore
) -> None:
    user_id = uuid.uuid4()
    await _admit(service, user_id, 5)

    with pytest.raises(EmailChangeLimitedError):
        await service.admit(user_id)

    [stored_key] = store.keys()
    assert store.count(stored_key) == 5


async def test_the_window_is_fixed_from_the_first_change(
    service: EmailChangeLimitService,
) -> None:
    user_id = uuid.uuid4()
    await service.admit(user_id)
    set_fake_now(T0 + timedelta(minutes=50))
    await _admit(service, user_id, 4)
    set_fake_now(T0 + timedelta(minutes=59, seconds=59))
    with pytest.raises(EmailChangeLimitedError):
        await service.admit(user_id)

    set_fake_now(T0 + timedelta(seconds=3600))

    await _admit(service, user_id, 5)
    with pytest.raises(EmailChangeLimitedError):
        await service.admit(user_id)


async def test_each_account_has_its_own_count(service: EmailChangeLimitService) -> None:
    blocked, other = uuid.uuid4(), uuid.uuid4()
    await _admit(service, blocked, 5)

    await _admit(service, other, 5)

    with pytest.raises(EmailChangeLimitedError):
        await service.admit(blocked)


async def test_the_key_is_an_hmac_of_the_account(
    service: EmailChangeLimitService, store: FakeLoginFailureStore, key: bytes
) -> None:
    user_id = uuid.uuid4()
    await service.admit(user_id)

    [stored_key] = store.keys()
    assert KEY_PREFIX == "email-change-limit:v1:"
    assert stored_key.startswith(KEY_PREFIX)
    digest = stored_key.removeprefix(KEY_PREFIX)
    assert len(digest) == 64
    assert int(digest, 16) >= 0
    assert str(user_id) not in stored_key
    assert user_id.hex not in stored_key
    assert digest == hmac.new(key, str(user_id).encode(), hashlib.sha256).hexdigest()


async def test_the_key_differs_from_the_other_two_counts_under_the_same_secret() -> None:
    keys = TokenKeys.derive(SecretStr(secrets.token_urlsafe(48)))
    same_id = uuid.uuid4()
    store = FakeLoginFailureStore(fake_utc_now)

    await EmailChangeLimitService(store, keys.email_change_limit).admit(same_id)
    await LoginLockoutService(store, keys.lockout).admit(str(same_id), "")
    reauth = ReauthLimitService(store, keys.reauth_limit, _AlwaysWrong())
    principal = Principal(user_id=same_id, session_id=same_id, role="user")
    with pytest.raises(CurrentPasswordInvalidError):
        await reauth.verify_current_password(principal, "stored", "typed")

    keys_by_prefix = {
        prefix: next(k for k in store.keys() if k.startswith(prefix)).removeprefix(prefix)
        for prefix in (KEY_PREFIX, LOCKOUT_PREFIX, REAUTH_PREFIX)
    }
    assert len(store.keys()) == 3
    assert len(set(keys_by_prefix.values())) == 3


async def test_an_unavailable_store_lets_the_change_through_and_logs_one_warning_each(
    service: EmailChangeLimitService,
    store: FakeLoginFailureStore,
    caplog: pytest.LogCaptureFixture,
) -> None:
    user_id = uuid.uuid4()
    store.available = False

    with caplog.at_level(logging.WARNING):
        await _admit(service, user_id, 6)

    lines = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert lines == ["emailChangeLimit=unavailable excType=builtins.ConnectionError"] * 6
    for line in lines:
        for leaked in (str(user_id), user_id.hex, KEY_PREFIX, "redis://"):
            assert leaked not in line


class _AlwaysWrong(PasswordHasher):
    """A hasher that refuses every password, without argon2."""

    async def verify(self, hashed: str, raw: str) -> bool:
        """Refuse."""
        return False
