"""Unit tests for ``ReauthLimitService``: the current-password attempt limit (system-design D10).

The service is built directly over ``FakeLoginFailureStore``; time moves with
``set_fake_now``, never by sleeping. ``CountingHasher`` stands in for argon2 through the
constructor, so a test can tell whether the password was checked at all.
"""

import hashlib
import hmac
import logging
import secrets
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest

from app.core.auth import Principal
from app.core.passwords import PasswordHasher
from app.modules.account.service.errors import CurrentPasswordInvalidError, ReauthLimitedError
from app.modules.account.service.lockout import KEY_PREFIX as LOCKOUT_PREFIX
from app.modules.account.service.lockout import LoginLockoutService
from app.modules.account.service.reauth_limit import (
    KEY_PREFIX,
    REAUTH_LIMIT_POLICY,
    ReauthLimitService,
)
from tests.support.clock import fake_utc_now, set_fake_now
from tests.support.lockout import FakeLoginFailureStore

T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
RIGHT = "Correct-Horse-7"
WRONG = "Wrong-Horse-7"


class CountingHasher(PasswordHasher):
    """A hasher whose stored form is ``plain:<password>``; counts every ``verify``."""

    def __init__(self) -> None:
        self.verified = 0

    async def verify(self, hashed: str, raw: str) -> bool:
        """Count the call and compare without argon2."""
        self.verified += 1
        return hashed == f"plain:{raw}"


STORED = f"plain:{RIGHT}"


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    set_fake_now(T0)
    yield
    set_fake_now(T0)


@pytest.fixture
def store() -> FakeLoginFailureStore:
    return FakeLoginFailureStore(fake_utc_now)


@pytest.fixture
def hasher() -> CountingHasher:
    return CountingHasher()


@pytest.fixture
def key() -> bytes:
    return secrets.token_bytes(32)


@pytest.fixture
def service(store: FakeLoginFailureStore, key: bytes, hasher: CountingHasher) -> ReauthLimitService:
    return ReauthLimitService(store, key, hasher)


def _principal(session_id: uuid.UUID | None = None) -> Principal:
    return Principal(user_id=uuid.uuid4(), session_id=session_id or uuid.uuid4(), role="user")


async def _fail(service: ReauthLimitService, principal: Principal, times: int) -> None:
    for _ in range(times):
        with pytest.raises(CurrentPasswordInvalidError):
            await service.verify_current_password(principal, STORED, WRONG)


def test_the_policy_is_ten_attempts_thirty_minutes_and_thirty_idle_days() -> None:
    assert REAUTH_LIMIT_POLICY.max_attempts == 10
    assert REAUTH_LIMIT_POLICY.lock_duration == timedelta(minutes=30)
    assert REAUTH_LIMIT_POLICY.idle_reset == timedelta(days=30)


async def test_01_04_s97_ten_wrong_passwords_then_the_eleventh_is_refused_unchecked(
    service: ReauthLimitService, hasher: CountingHasher
) -> None:
    """[01-04-S97] Ten wrong passwords are each 400; the eleventh is 429 and not checked."""
    principal = _principal()
    await _fail(service, principal, 10)
    assert hasher.verified == 10

    with pytest.raises(ReauthLimitedError):
        await service.verify_current_password(principal, STORED, RIGHT)

    assert hasher.verified == 10


async def test_01_04_s101_a_right_password_resets_the_count(
    service: ReauthLimitService, store: FakeLoginFailureStore
) -> None:
    """[01-04-S101] A right password after wrong ones clears the count."""
    principal = _principal()
    await _fail(service, principal, 4)

    await service.verify_current_password(principal, STORED, RIGHT)

    assert store.keys() == []
    await _fail(service, principal, 10)
    with pytest.raises(ReauthLimitedError):
        await service.verify_current_password(principal, STORED, WRONG)


async def test_01_04_s99_each_session_has_its_own_count(service: ReauthLimitService) -> None:
    """[01-04-S99] Another session of the same account is not limited."""
    blocked = _principal()
    other = Principal(user_id=blocked.user_id, session_id=uuid.uuid4(), role="user")
    await _fail(service, blocked, 10)

    await service.verify_current_password(other, STORED, RIGHT)

    with pytest.raises(ReauthLimitedError):
        await service.verify_current_password(blocked, STORED, RIGHT)


async def test_01_04_s102_the_limit_ends_after_thirty_minutes(service: ReauthLimitService) -> None:
    """[01-04-S102] Thirty minutes after the tenth error the count starts again."""
    principal = _principal()
    await _fail(service, principal, 10)
    set_fake_now(T0 + timedelta(minutes=29, seconds=59))
    with pytest.raises(ReauthLimitedError):
        await service.verify_current_password(principal, STORED, RIGHT)

    set_fake_now(T0 + timedelta(minutes=30))

    await _fail(service, principal, 1)
    await service.verify_current_password(principal, STORED, RIGHT)


async def test_a_missing_password_counts_as_a_wrong_one(
    service: ReauthLimitService, hasher: CountingHasher, store: FakeLoginFailureStore
) -> None:
    principal = _principal()

    with pytest.raises(CurrentPasswordInvalidError):
        await service.verify_current_password(principal, STORED, None)

    assert hasher.verified == 1
    assert len(store.attempts) == 1


async def test_the_key_is_an_hmac_of_the_session_and_differs_from_the_lockout_key(
    service: ReauthLimitService, store: FakeLoginFailureStore, key: bytes
) -> None:
    principal = _principal()
    await _fail(service, principal, 1)

    [stored_key] = store.keys()
    assert stored_key.startswith(KEY_PREFIX)
    assert KEY_PREFIX == "reauth-limit:v1:"
    digest = stored_key.removeprefix(KEY_PREFIX)
    assert len(digest) == 64
    assert int(digest, 16) >= 0
    assert str(principal.session_id) not in stored_key
    assert principal.session_id.hex not in stored_key
    expected = hmac.new(key, str(principal.session_id).encode(), hashlib.sha256).hexdigest()
    assert digest == expected

    lockout_store = FakeLoginFailureStore(fake_utc_now)
    await LoginLockoutService(lockout_store, key).admit(str(principal.session_id), "")
    [lockout_key] = lockout_store.keys()
    assert lockout_key.startswith(LOCKOUT_PREFIX)
    assert lockout_key.removeprefix(LOCKOUT_PREFIX) != digest


async def test_an_unavailable_store_lets_the_check_through_and_logs_two_warnings(
    service: ReauthLimitService,
    store: FakeLoginFailureStore,
    hasher: CountingHasher,
    caplog: pytest.LogCaptureFixture,
) -> None:
    principal = _principal()
    store.available = False

    with caplog.at_level(logging.WARNING):
        for _ in range(11):
            with pytest.raises(CurrentPasswordInvalidError):
                await service.verify_current_password(principal, STORED, WRONG)
        await service.verify_current_password(principal, STORED, RIGHT)

    assert hasher.verified == 12
    lines = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert lines.count("reauthLimit=unavailable step=admit excType=builtins.ConnectionError") == 12
    assert (
        lines.count("reauthLimit=unavailable step=succeeded excType=builtins.ConnectionError") == 1
    )
    assert len(lines) == 13
    for line in lines:
        for leaked in (str(principal.session_id), str(principal.user_id), KEY_PREFIX, "redis://"):
            assert leaked not in line


class ClearFails(FakeLoginFailureStore):
    """A store that counts normally but is unreachable when clearing."""

    async def clear(self, key: str) -> None:
        """Fail like an unreachable Redis."""
        self.available = False
        await super().clear(key)


async def test_a_failed_clear_after_a_right_password_is_logged_and_not_raised(
    caplog: pytest.LogCaptureFixture,
) -> None:
    principal = _principal()
    failing = ClearFails(fake_utc_now)
    service = ReauthLimitService(failing, secrets.token_bytes(32), CountingHasher())
    await _fail(service, principal, 2)

    with caplog.at_level(logging.WARNING):
        await service.verify_current_password(principal, STORED, RIGHT)

    [line] = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert line == "reauthLimit=unavailable step=succeeded excType=builtins.ConnectionError"
    assert failing.count(failing.attempts[0]) == 3
