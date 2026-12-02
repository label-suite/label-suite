"""Integration tests for ``RedisLoginFailureStore`` against a real Redis (design D6).

The Lua scripts' atomic "check and count", the two TTLs of ``attempt`` and the fixed
window of ``hit`` can only be shown on a real server. The store is built straight from
``TEST_REDIS_URL``; each test uses a random key and deletes it afterwards, and the TTLs
are read rather than waited out. Without ``TEST_REDIS_URL`` every test here is skipped;
with it set but unreachable they fail, so a CI job that sets it cannot pass without
running them.
"""

import asyncio
import os
import secrets
from collections.abc import AsyncIterator

import pytest
from redis.asyncio import Redis

from app.modules.account.repository.login_failures import (
    LoginFailureStoreUnavailable,
    RedisLoginFailureStore,
)
from app.modules.account.service.email_change_limit import EMAIL_CHANGE_LIMIT
from app.modules.account.service.email_change_limit import KEY_PREFIX as EMAIL_CHANGE_KEY_PREFIX
from app.modules.account.service.reauth_limit import KEY_PREFIX as REAUTH_KEY_PREFIX
from app.modules.account.service.reauth_limit import REAUTH_LIMIT_POLICY

TEST_REDIS_URL = os.environ.get("TEST_REDIS_URL") or None

pytestmark = [
    pytest.mark.integration,
    pytest.mark.redis,
    pytest.mark.skipif(TEST_REDIS_URL is None, reason="needs TEST_REDIS_URL (a Redis server)"),
]

LIMIT = 10
LOCK_SECONDS = 1800
IDLE_SECONDS = 2_592_000  # 30 days


@pytest.fixture
async def redis_url() -> str:
    assert TEST_REDIS_URL is not None
    return TEST_REDIS_URL


@pytest.fixture
async def raw(redis_url: str) -> AsyncIterator[Redis]:
    """A plain client on the same database, for reading TTLs and cleaning up."""
    client = Redis.from_url(redis_url)
    try:
        yield client
    finally:
        await client.aclose()


@pytest.fixture
async def store(redis_url: str) -> AsyncIterator[RedisLoginFailureStore]:
    built = RedisLoginFailureStore.from_url(redis_url)
    try:
        yield built
    finally:
        await built.aclose()


@pytest.fixture
async def key(raw: Redis) -> AsyncIterator[str]:
    value = f"login-lockout:test:{secrets.token_hex(16)}"
    try:
        yield value
    finally:
        await raw.delete(value)


async def _attempt(store: RedisLoginFailureStore, key: str) -> bool:
    return await store.attempt(key, LIMIT, LOCK_SECONDS, IDLE_SECONDS)


async def test_twenty_concurrent_attempts_let_exactly_ten_through(
    store: RedisLoginFailureStore, raw: Redis, key: str
) -> None:
    results = await asyncio.gather(*(_attempt(store, key) for _ in range(20)))

    assert results.count(True) == 10
    assert results.count(False) == 10
    assert int(await raw.get(key)) == LIMIT


async def test_below_the_limit_every_attempt_resets_the_thirty_day_ttl(
    store: RedisLoginFailureStore, raw: Redis, key: str
) -> None:
    for count in range(1, LIMIT):
        assert await _attempt(store, key) is True
        assert int(await raw.get(key)) == count
        assert IDLE_SECONDS - 5 <= await raw.ttl(key) <= IDLE_SECONDS
        await raw.expire(key, 60)  # shorten it, so the next attempt must reset it


async def test_the_tenth_attempt_starts_the_thirty_minutes(
    store: RedisLoginFailureStore, raw: Redis, key: str
) -> None:
    for _ in range(LIMIT):
        assert await _attempt(store, key) is True

    assert int(await raw.get(key)) == LIMIT
    assert LOCK_SECONDS - 5 <= await raw.ttl(key) <= LOCK_SECONDS


async def test_a_locked_attempt_is_refused_without_counting_or_extending(
    store: RedisLoginFailureStore, raw: Redis, key: str
) -> None:
    for _ in range(LIMIT):
        await _attempt(store, key)
    await raw.expire(key, 120)

    assert await _attempt(store, key) is False

    assert int(await raw.get(key)) == LIMIT
    assert 100 <= await raw.ttl(key) <= 120


async def test_clear_deletes_the_key(store: RedisLoginFailureStore, raw: Redis, key: str) -> None:
    await _attempt(store, key)

    await store.clear(key)

    assert await raw.exists(key) == 0
    await store.clear(key)  # clearing a missing key is not an error


async def test_an_unreachable_server_raises_the_unavailable_error_without_text() -> None:
    dead = RedisLoginFailureStore.from_url("redis://127.0.0.1:1/2")
    try:
        with pytest.raises(LoginFailureStoreUnavailable) as attempt_error:
            await _attempt(dead, "login-lockout:test:dead")
        with pytest.raises(LoginFailureStoreUnavailable) as clear_error:
            await dead.clear("login-lockout:test:dead")
    finally:
        await dead.aclose()

    for error in (attempt_error.value, clear_error.value):
        assert str(error) == ""
        assert error.args == ()
        assert error.__cause__ is None
        assert error.__suppress_context__ is True


@pytest.fixture
async def reauth_key(raw: Redis) -> AsyncIterator[str]:
    value = f"{REAUTH_KEY_PREFIX}test:{secrets.token_hex(16)}"
    try:
        yield value
    finally:
        await raw.delete(value)


async def _reauth_attempt(store: RedisLoginFailureStore, key: str) -> bool:
    policy = REAUTH_LIMIT_POLICY
    return await store.attempt(key, policy.max_attempts, policy.lock_seconds, policy.idle_seconds)


async def test_a_reauth_key_locks_for_thirty_minutes_and_leaves_lockout_keys_alone(
    store: RedisLoginFailureStore, raw: Redis, key: str, reauth_key: str
) -> None:
    assert await _attempt(store, key) is True
    for _ in range(REAUTH_LIMIT_POLICY.max_attempts):
        assert await _reauth_attempt(store, reauth_key) is True
    assert LOCK_SECONDS - 5 <= await raw.ttl(reauth_key) <= LOCK_SECONDS
    await raw.expire(reauth_key, 120)

    assert await _reauth_attempt(store, reauth_key) is False

    assert int(await raw.get(reauth_key)) == REAUTH_LIMIT_POLICY.max_attempts
    assert 100 <= await raw.ttl(reauth_key) <= 120
    assert int(await raw.get(key)) == 1
    assert IDLE_SECONDS - 5 <= await raw.ttl(key) <= IDLE_SECONDS
    assert await _attempt(store, key) is True
    await store.clear(reauth_key)
    assert int(await raw.get(key)) == 2


WINDOW_LIMIT = EMAIL_CHANGE_LIMIT.limit
WINDOW_SECONDS = EMAIL_CHANGE_LIMIT.window_seconds


@pytest.fixture
async def window_key(raw: Redis) -> AsyncIterator[str]:
    value = f"{EMAIL_CHANGE_KEY_PREFIX}test:{secrets.token_hex(16)}"
    try:
        yield value
    finally:
        await raw.delete(value)


async def _hit(store: RedisLoginFailureStore, key: str) -> bool:
    return await store.hit(key, WINDOW_LIMIT, WINDOW_SECONDS)


async def test_the_first_hit_sets_the_one_hour_window_and_later_hits_do_not_extend_it(
    store: RedisLoginFailureStore, raw: Redis, window_key: str
) -> None:
    assert await _hit(store, window_key) is True
    assert int(await raw.get(window_key)) == 1
    assert WINDOW_SECONDS - 5 <= await raw.ttl(window_key) <= WINDOW_SECONDS
    await raw.expire(window_key, 120)

    for count in range(2, WINDOW_LIMIT + 1):
        assert await _hit(store, window_key) is True
        assert int(await raw.get(window_key)) == count
        assert 100 <= await raw.ttl(window_key) <= 120


async def test_a_hit_at_the_limit_is_refused_without_counting(
    store: RedisLoginFailureStore, raw: Redis, window_key: str
) -> None:
    for _ in range(WINDOW_LIMIT):
        assert await _hit(store, window_key) is True
    await raw.expire(window_key, 120)

    assert await _hit(store, window_key) is False

    assert int(await raw.get(window_key)) == WINDOW_LIMIT
    assert 100 <= await raw.ttl(window_key) <= 120


async def test_concurrent_hits_let_exactly_the_limit_through(
    store: RedisLoginFailureStore, raw: Redis, window_key: str
) -> None:
    results = await asyncio.gather(*(_hit(store, window_key) for _ in range(12)))

    assert results.count(True) == WINDOW_LIMIT
    assert int(await raw.get(window_key)) == WINDOW_LIMIT


async def test_hit_and_attempt_keys_do_not_affect_each_other(
    store: RedisLoginFailureStore, raw: Redis, key: str, window_key: str
) -> None:
    assert await _attempt(store, key) is True
    for _ in range(WINDOW_LIMIT):
        assert await _hit(store, window_key) is True

    assert await _hit(store, window_key) is False
    assert await _attempt(store, key) is True

    assert int(await raw.get(key)) == 2
    assert IDLE_SECONDS - 5 <= await raw.ttl(key) <= IDLE_SECONDS
    assert int(await raw.get(window_key)) == WINDOW_LIMIT


async def test_an_unreachable_server_makes_hit_raise_the_unavailable_error_without_text() -> None:
    dead = RedisLoginFailureStore.from_url("redis://127.0.0.1:1/2")
    try:
        with pytest.raises(LoginFailureStoreUnavailable) as hit_error:
            await _hit(dead, "email-change-limit:test:dead")
    finally:
        await dead.aclose()

    assert str(hit_error.value) == ""
    assert hit_error.value.args == ()
    assert hit_error.value.__cause__ is None
