"""Unit tests for ``LoginLockoutService`` (login-state-security 2.4; design D2–D4).

``FakeLoginFailureStore`` follows the Lua script's rules, and the fake clock moves time,
so the 30-minute lock and the 30-day idle reset are checked without sleeping.
"""

import logging
import secrets
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta

import pytest

from app.modules.account.service.errors import LoginLockedError
from app.modules.account.service.lockout import (
    KEY_PREFIX,
    LockoutTicket,
    LoginLockoutPolicy,
    LoginLockoutService,
)
from tests.support.clock import fake_utc_now, set_fake_now
from tests.support.lockout import FakeLoginFailureStore

T0 = datetime(2026, 11, 30, 8, 0, tzinfo=UTC)
EMAIL = "user@example.com"
ADDRESS = "203.0.113.7"


@pytest.fixture(autouse=True)
def frozen_clock() -> Iterator[None]:
    set_fake_now(T0)
    yield
    set_fake_now(T0)


@pytest.fixture
def store() -> FakeLoginFailureStore:
    return FakeLoginFailureStore(fake_utc_now)


@pytest.fixture
def service(store: FakeLoginFailureStore) -> LoginLockoutService:
    return LoginLockoutService(store, secrets.token_bytes(32))


async def _admit_times(service: LoginLockoutService, times: int, email: str = EMAIL) -> None:
    for _ in range(times):
        ticket = await service.admit(email, ADDRESS)
        assert ticket.counted is True


def _advance(delta: timedelta) -> None:
    set_fake_now(fake_utc_now() + delta)


async def test_ten_attempts_go_on_and_the_eleventh_is_refused(
    service: LoginLockoutService, store: FakeLoginFailureStore
) -> None:
    await _admit_times(service, 10)

    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)

    assert len(store.attempts) == 11
    assert store.count(store.attempts[0]) == 10


async def test_a_success_on_the_tenth_attempt_resets_the_count(
    service: LoginLockoutService,
) -> None:
    await _admit_times(service, 9)
    tenth = await service.admit(EMAIL, ADDRESS)

    await service.succeeded(tenth)

    await _admit_times(service, 10)
    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)


async def test_after_thirty_minutes_the_count_starts_from_zero(
    service: LoginLockoutService,
) -> None:
    await _admit_times(service, 10)
    _advance(timedelta(minutes=30))

    await _admit_times(service, 10)
    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)


async def test_a_refused_attempt_does_not_extend_the_lock(
    service: LoginLockoutService, store: FakeLoginFailureStore
) -> None:
    await _admit_times(service, 10)
    _advance(timedelta(minutes=29))
    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)

    _advance(timedelta(minutes=1))

    assert (await service.admit(EMAIL, ADDRESS)).counted is True
    assert store.count(store.attempts[0]) == 1


async def test_a_count_below_the_limit_expires_after_thirty_idle_days(
    service: LoginLockoutService,
) -> None:
    await _admit_times(service, 9)
    _advance(timedelta(days=30))

    await _admit_times(service, 10)
    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)


async def test_an_attempt_on_day_twenty_nine_carries_on_the_count(
    service: LoginLockoutService,
) -> None:
    await _admit_times(service, 9)
    _advance(timedelta(days=29))

    await _admit_times(service, 1)
    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)


async def test_every_counted_attempt_restarts_the_thirty_days(
    service: LoginLockoutService,
) -> None:
    for _ in range(9):
        await _admit_times(service, 1)
        _advance(timedelta(days=29))

    await _admit_times(service, 1)
    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)


async def test_another_address_has_its_own_count(service: LoginLockoutService) -> None:
    await _admit_times(service, 10)

    assert (await service.admit(EMAIL, "198.51.100.1")).counted is True


async def test_the_key_is_an_hmac_without_the_email_or_address(
    service: LoginLockoutService, store: FakeLoginFailureStore
) -> None:
    await service.admit(EMAIL, ADDRESS)

    [key] = store.keys()
    assert key.startswith(KEY_PREFIX)
    assert len(key) == len(KEY_PREFIX) + 64
    for leaked in (EMAIL, "user", "example", ADDRESS):
        assert leaked not in key


async def test_two_spellings_of_one_email_share_a_key(
    service: LoginLockoutService, store: FakeLoginFailureStore
) -> None:
    await _admit_times(service, 5, "user@example.com")
    await _admit_times(service, 5, " USER@Example.com ")

    assert len(set(store.attempts)) == 1
    with pytest.raises(LoginLockedError):
        await service.admit("user@example.com", ADDRESS)


async def test_an_email_over_254_characters_once_folded_still_gets_a_key(
    service: LoginLockoutService, store: FakeLoginFailureStore
) -> None:
    email = "a" * (255 - len("@example.com")) + "@example.com"

    ticket = await service.admit(email, ADDRESS)

    assert ticket.counted is True
    assert store.keys() == [ticket.key]


async def test_the_key_depends_on_the_secret_key() -> None:
    first, second = FakeLoginFailureStore(fake_utc_now), FakeLoginFailureStore(fake_utc_now)

    await LoginLockoutService(first, b"a" * 32).admit(EMAIL, ADDRESS)
    await LoginLockoutService(second, b"b" * 32).admit(EMAIL, ADDRESS)

    assert first.keys() != second.keys()


async def test_an_unavailable_store_lets_the_attempt_through_uncounted(
    service: LoginLockoutService,
    store: FakeLoginFailureStore,
    caplog: pytest.LogCaptureFixture,
) -> None:
    store.available = False

    with caplog.at_level(logging.WARNING):
        tickets = [await service.admit(EMAIL, ADDRESS) for _ in range(11)]

    assert all(ticket.counted is False for ticket in tickets)
    lines = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert len(lines) == 11
    for line in lines:
        assert line == "loginLockout=unavailable step=admit excType=builtins.ConnectionError"
        for leaked in (EMAIL, ADDRESS, tickets[0].key, "redis://"):
            assert leaked not in line


async def test_succeeded_clears_only_a_counted_ticket(
    service: LoginLockoutService, store: FakeLoginFailureStore
) -> None:
    await service.succeeded(LockoutTicket(key=KEY_PREFIX + "0" * 64, counted=False))
    assert store.cleared == []

    ticket = await service.admit(EMAIL, ADDRESS)
    await service.succeeded(ticket)

    assert store.cleared == [ticket.key]
    assert store.keys() == []


async def test_a_failed_clear_is_logged_and_not_raised(
    service: LoginLockoutService,
    store: FakeLoginFailureStore,
    caplog: pytest.LogCaptureFixture,
) -> None:
    ticket = await service.admit(EMAIL, ADDRESS)
    store.available = False

    with caplog.at_level(logging.WARNING):
        await service.succeeded(ticket)

    [line] = [r.getMessage() for r in caplog.records if r.levelno == logging.WARNING]
    assert line == "loginLockout=unavailable step=succeeded excType=builtins.ConnectionError"
    assert ticket.key not in line


def test_the_ticket_repr_hides_the_key() -> None:
    ticket = LockoutTicket(key=KEY_PREFIX + "f" * 64, counted=True)

    assert "f" * 64 not in repr(ticket)


async def test_a_custom_policy_changes_the_limit(store: FakeLoginFailureStore) -> None:
    policy = LoginLockoutPolicy(max_attempts=2)
    service = LoginLockoutService(store, secrets.token_bytes(32), policy)

    await _admit_times(service, 2)
    with pytest.raises(LoginLockedError):
        await service.admit(EMAIL, ADDRESS)
