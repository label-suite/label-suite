"""Integration tests for ``POST /api/v1/session-refreshes`` (task 4.2, spec ``login-session``).

Time is moved by rewriting ``started_at``, ``last_seen_at`` and ``consumed_at`` in the
test database, so the real clock of the app decides as it would in production.
"""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.cookies import ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE
from app.core.tokens import AccessTokenCodec, TokenKeys, hash_token
from app.modules.account.models import AccountRefreshToken, AccountSession, User
from app.modules.account.repository.account_lock import LockPoint
from app.modules.account.service import (
    SessionExpiredError,
    SessionInvalidError,
    SessionService,
)
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user, sessions_of, tokens_of
from tests.support.browser import SESSION_COOKIES, Browser, cleared, set_cookies

pytestmark = pytest.mark.integration

REFRESH = "/api/v1/session-refreshes"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))


async def _signed_in(client: httpx.AsyncClient) -> Browser:
    browser = Browser(client)
    assert (await browser.sign_in()).status_code == 201
    return browser


async def _shift(db: AsyncSession, user: User, *, started: timedelta, idle: timedelta) -> None:
    now = datetime.now(UTC)
    await db.execute(
        update(AccountSession)
        .where(AccountSession.user_id == user.id)
        .values(started_at=now - started, last_seen_at=now - idle)
    )
    await db.commit()


def _code(response: httpx.Response) -> tuple[int, str]:
    return response.status_code, response.json()["code"]


async def test_refresh_rotates_the_token_and_keeps_the_session(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    browser = await _signed_in(client)
    old_refresh = browser.cookies[REFRESH_COOKIE]

    response = await browser.refresh()

    assert response.status_code == 201
    assert response.headers["Location"] == "/api/v1/current-session"
    assert set(response.json()["data"]["user"]) == {"id", "name", "email", "role", "avatarUrl"}
    assert set(set_cookies(response)) == set(SESSION_COOKIES)
    assert browser.cookies[REFRESH_COOKIE] != old_refresh
    assert (await browser.me()).status_code == 200


async def test_refresh_without_a_refresh_cookie_is_auth_required(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await client.post(REFRESH, json={})

    assert _code(response) == (401, "AUTH_REQUIRED")
    assert response.headers.get_list("set-cookie") == []


async def test_refresh_only_takes_an_empty_object(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    await add_user(account_db)
    browser = await _signed_in(client)

    response = await browser.request("POST", REFRESH, json={"sid": "x"})

    assert _code(response) == (422, "VALIDATION_FAILED")


async def test_a_deactivated_account_cannot_refresh(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client)
    await account_db.execute(update(User).where(User.id == user.id).values(is_active=False))
    await account_db.commit()

    response = await browser.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_INVALID")
    assert cleared(response) == set(SESSION_COOKIES)
    (row,) = await sessions_of(account_db, user.id)
    assert len(await tokens_of(account_db, row.id)) == 1


async def test_an_invalid_token_is_refused_twenty_times_without_a_lockout(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S47] An invalid token is refused twenty times without a lockout."""

    headers = {"Cookie": f"{REFRESH_COOKIE}=no-such-token"}

    codes = {_code(await client.post(REFRESH, json={}, headers=headers)) for _ in range(20)}

    assert codes == {(401, "ACCOUNT_SESSION_INVALID")}


async def test_the_absolute_limit_expires_the_session(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S06][01-05-S37] The absolute limit expires the session."""

    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=90), idle=timedelta(minutes=1))

    response = await browser.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_EXPIRED")
    assert cleared(response) == set(SESSION_COOKIES)
    (row,) = await sessions_of(account_db, user.id)
    assert row.revoked_at is not None
    assert row.logged_out_at is None


async def test_seven_days_idle_expires_the_session(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S07][01-05-S37] Seven days idle expires the session."""

    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=8), idle=timedelta(days=7, minutes=1))

    response = await browser.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_EXPIRED")
    (row,) = await sessions_of(account_db, user.id)
    assert row.logged_out_at is None


async def test_daily_use_keeps_the_session_alive_on_day_ten(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S08] Daily use keeps the session alive on day ten."""

    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=10), idle=timedelta(days=1))

    assert (await browser.refresh()).status_code == 201
    assert (await browser.me()).status_code == 200


async def test_extending_never_passes_the_absolute_limit(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S09] Extending never passes the absolute limit."""

    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=89), idle=timedelta(days=1))

    response = await browser.refresh()

    assert response.status_code == 201
    (row,) = await sessions_of(account_db, user.id)
    limit = row.started_at + timedelta(days=90)
    newest = (await tokens_of(account_db, row.id))[-1]
    assert newest.expires_at <= limit
    seconds_left = (limit - datetime.now(UTC)).total_seconds()
    max_ages = {
        name: int(attributes["max-age"]) for name, (_, attributes) in set_cookies(response).items()
    }
    assert max_ages[ACCESS_COOKIE] <= seconds_left + 1
    assert max_ages[CSRF_COOKIE] <= seconds_left + 1
    assert max_ages[REFRESH_COOKIE] <= seconds_left + timedelta(days=30).total_seconds() + 1

    await _shift(account_db, user, started=timedelta(days=90), idle=timedelta(minutes=1))
    assert _code(await browser.refresh()) == (401, "ACCOUNT_SESSION_EXPIRED")


async def test_a_browser_back_after_eight_days_hears_that_the_session_expired(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=8), idle=timedelta(days=8))
    browser.advance(timedelta(days=8))

    assert set(browser.cookies) == {REFRESH_COOKIE}
    assert _code(await browser.me()) == (401, "AUTH_REQUIRED")
    response = await browser.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_EXPIRED")
    assert cleared(response) == set(SESSION_COOKIES)
    assert _code(await browser.refresh()) == (401, "AUTH_REQUIRED")


async def test_a_browser_back_after_ninety_days_hears_that_the_session_expired(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=89), idle=timedelta(days=1))
    assert (await browser.refresh()).status_code == 201
    await _shift(account_db, user, started=timedelta(days=90), idle=timedelta(days=1))
    browser.advance(timedelta(days=1))

    assert set(browser.cookies) == {REFRESH_COOKIE}
    assert _code(await browser.me()) == (401, "AUTH_REQUIRED")
    response = await browser.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_EXPIRED")
    assert cleared(response) == set(SESSION_COOKIES)


async def test_a_browser_back_after_thirty_eight_days_has_no_cookie_left(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=38), idle=timedelta(days=38))
    browser.advance(timedelta(days=38))

    assert browser.cookies == {}
    assert _code(await browser.refresh()) == (401, "AUTH_REQUIRED")


async def test_signing_out_after_the_expiry_records_no_logout(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client)
    await _shift(account_db, user, started=timedelta(days=8), idle=timedelta(days=8))
    browser.advance(timedelta(days=8))
    assert set(browser.cookies) == {REFRESH_COOKIE}

    response = await browser.sign_out()

    assert response.status_code == 204
    assert cleared(response) == set(SESSION_COOKIES)
    (row,) = await sessions_of(account_db, user.id)
    assert (row.revoked_at, row.logged_out_at) == (None, None)


async def test_another_account_signing_in_replaces_the_expired_token(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    first = await add_user(account_db)
    second = await add_user(account_db, email="second@example.com")
    browser = await _signed_in(client)
    await _shift(account_db, first, started=timedelta(days=8), idle=timedelta(days=8))
    old = dict(browser.cookies)
    browser.advance(timedelta(days=8))
    assert set(browser.cookies) == {REFRESH_COOKIE}

    assert (await browser.sign_in("second@example.com")).status_code == 201

    assert set(browser.cookies) == set(SESSION_COOKIES)
    assert all(browser.cookies[name] != old[name] for name in SESSION_COOKIES)
    response = await browser.refresh()
    assert response.status_code == 201
    assert response.json()["data"]["user"]["id"] == str(second.id)


async def test_two_tabs_finding_the_expiry_one_after_the_other_both_hear_expired(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    tab_a = await _signed_in(client)
    tab_b = Browser(client)
    tab_b.cookies = dict(tab_a.cookies)
    await _shift(account_db, user, started=timedelta(days=8), idle=timedelta(days=7, minutes=1))

    first = await tab_a.refresh()
    (after_first,) = await sessions_of(account_db, user.id)
    ended_at = after_first.revoked_at
    second = await tab_b.refresh()

    for response in (first, second):
        assert _code(response) == (401, "ACCOUNT_SESSION_EXPIRED")
        assert cleared(response) == set(SESSION_COOKIES)
    (row,) = await sessions_of(account_db, user.id)
    assert ended_at is not None
    assert (row.revoked_at, row.logged_out_at) == (ended_at, None)
    (token,) = await tokens_of(account_db, row.id)
    assert token.consumed_at is None


@pytest.mark.parametrize(
    ("days", "expected"),
    [(8, SessionExpiredError), (1, SessionInvalidError)],
    ids=["expired", "signed-out"],
)
async def test_a_session_ended_while_a_refresh_waits_for_the_lock_keeps_its_reason(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    days: int,
    expected: type[Exception],
) -> None:
    """The other tab ends the session between this refresh's lookup and its re-read."""
    user = await add_user(account_db)
    other_tab = await _signed_in(client)
    raw = other_tab.cookies[REFRESH_COOKIE]
    await _shift(account_db, user, started=timedelta(days=days), idle=timedelta(days=days))

    async def end_it(point: LockPoint, _user_id: uuid.UUID) -> None:
        if point == "before_target":
            if expected is SessionExpiredError:
                assert _code(await other_tab.refresh()) == (401, "ACCOUNT_SESSION_EXPIRED")
            else:
                assert (await other_tab.sign_out()).status_code == 204

    async with async_sessionmaker(account_db.bind)() as db:
        service = SessionService(
            db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf, pause=end_it
        )
        with pytest.raises(expected):
            await service.refresh(raw, datetime.now(UTC))

    (row,) = await sessions_of(account_db, user.id)
    assert row.revoked_at is not None
    assert len(await tokens_of(account_db, row.id)) == 1


async def test_an_unused_token_past_its_own_limit_leaves_the_session_to_the_other_tab(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    tab_a = await _signed_in(client)
    tab_b = Browser(client)
    tab_b.cookies = dict(tab_a.cookies)
    assert (await tab_a.refresh()).status_code == 201
    assert (await tab_b.refresh()).status_code == 201
    await account_db.execute(
        update(AccountRefreshToken)
        .where(AccountRefreshToken.token_hash == hash_token(tab_b.cookies[REFRESH_COOKIE]))
        .values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    await account_db.commit()
    (before,) = await sessions_of(account_db, user.id)
    last_seen_at = before.last_seen_at

    response = await tab_b.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_EXPIRED")
    assert cleared(response) == set(SESSION_COOKIES)
    (row,) = await sessions_of(account_db, user.id)
    assert (row.last_seen_at, row.revoked_at) == (last_seen_at, None)
    assert len(await tokens_of(account_db, row.id)) == 3
    assert (await tab_a.refresh()).status_code == 201


async def test_a_session_signed_out_before_its_limit_stays_invalid_after_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    browser = await _signed_in(client)
    replay = Browser(client)
    replay.cookies = dict(browser.cookies)
    assert (await browser.sign_out()).status_code == 204
    signed_out_at = datetime.now(UTC) - timedelta(days=8)
    await account_db.execute(
        update(AccountSession)
        .where(AccountSession.user_id == user.id)
        .values(
            started_at=signed_out_at - timedelta(days=1),
            last_seen_at=signed_out_at - timedelta(hours=1),
            revoked_at=signed_out_at,
            logged_out_at=signed_out_at,
        )
    )
    await account_db.commit()

    response = await replay.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_INVALID")
    assert cleared(response) == set(SESSION_COOKIES)


async def test_a_deactivated_account_never_hears_that_its_session_expired(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    tab_a = await _signed_in(client)
    tab_b = Browser(client)
    tab_b.cookies = dict(tab_a.cookies)
    await _shift(account_db, user, started=timedelta(days=8), idle=timedelta(days=8))
    assert _code(await tab_a.refresh()) == (401, "ACCOUNT_SESSION_EXPIRED")
    await account_db.execute(update(User).where(User.id == user.id).values(is_active=False))
    await account_db.commit()

    assert _code(await tab_b.refresh()) == (401, "ACCOUNT_SESSION_INVALID")


async def test_two_tabs_refreshing_together_share_one_session(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S22] Two tabs refreshing together share one session."""

    user = await add_user(account_db)
    tab_a = await _signed_in(client)
    other_device = await _signed_in(client)
    tab_b = Browser(client)
    tab_b.cookies = dict(tab_a.cookies)
    before = dict(tab_a.cookies)

    first, second = await tab_a.refresh(), await tab_b.refresh()

    assert (first.status_code, second.status_code) == (201, 201)
    for response in (first, second):
        assert set(set_cookies(response)) == set(SESSION_COOKIES)
        assert not cleared(response)
    assert tab_a.cookies[REFRESH_COOKIE] != before[REFRESH_COOKIE]
    assert tab_b.cookies[REFRESH_COOKIE] != before[REFRESH_COOKIE]
    rows = await sessions_of(account_db, user.id)
    assert len(rows) == 2 and all(row.revoked_at is None for row in rows)
    assert {_session_of(tab_a), _session_of(tab_b)} == {_session_of(Browser(client), before)}
    assert (await tab_a.me()).status_code == 200
    assert (await tab_b.me()).status_code == 200
    assert (await other_device.me()).status_code == 200


async def test_a_third_use_within_the_grace_conflicts_without_touching_cookies(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S25] A third use within the grace conflicts without touching cookies."""

    user = await add_user(account_db)
    tab = await _signed_in(client)
    other_device = await _signed_in(client)
    stale = dict(tab.cookies)
    for _ in range(2):
        clone = Browser(client)
        clone.cookies = dict(stale)
        assert (await clone.refresh()).status_code == 201
    third = Browser(client)
    third.cookies = dict(stale)

    response = await third.refresh()

    assert _code(response) == (409, "ACCOUNT_REFRESH_CONFLICT")
    assert response.headers.get_list("set-cookie") == []
    assert all(row.revoked_at is None for row in await sessions_of(account_db, user.id))
    assert (await other_device.me()).status_code == 200


async def test_reuse_outside_the_grace_signs_every_device_out(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S26] Reuse outside the grace signs every device out."""

    user = await add_user(account_db)
    device_a = await _signed_in(client)
    device_b = await _signed_in(client)
    thief = Browser(client)
    thief.cookies = dict(device_a.cookies)
    assert (await device_a.refresh()).status_code == 201
    await account_db.execute(
        update(AccountRefreshToken)
        .where(AccountRefreshToken.consumed_at.is_not(None))
        .values(consumed_at=datetime.now(UTC) - timedelta(minutes=5))
    )
    await account_db.commit()

    response = await thief.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_INVALID")
    for device in (device_a, device_b):
        assert _code(await device.me()) == (401, "AUTH_REQUIRED")
        assert _code(await device.refresh()) == (401, "ACCOUNT_SESSION_INVALID")
    rows = await sessions_of(account_db, user.id)
    assert all(row.revoked_at is not None and row.logged_out_at is None for row in rows)


async def test_a_signed_out_session_has_no_grace(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-05-S29] A signed-out session has no grace."""

    user = await add_user(account_db)
    device_a = await _signed_in(client)
    device_b = await _signed_in(client)
    replay = Browser(client)
    replay.cookies = dict(device_a.cookies)
    assert (await device_a.sign_out()).status_code == 204

    response = await replay.refresh()

    assert _code(response) == (401, "ACCOUNT_SESSION_INVALID")
    assert (await device_b.me()).status_code == 200
    first, second = await sessions_of(account_db, user.id)
    assert first.revoked_at is not None
    assert second.revoked_at is None and second.logged_out_at is None


def _session_of(browser: Browser, cookies: dict[str, str] | None = None) -> uuid.UUID:
    raw = (cookies or browser.cookies)[ACCESS_COOKIE]
    return AccessTokenCodec(KEYS.access).decode(raw, now=datetime.now(UTC)).session_id
