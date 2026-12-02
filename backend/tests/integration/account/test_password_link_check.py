"""Integration tests for ``POST /api/v1/password-link-checks`` (reset-password task 3.1).

Through the production app on the test database (both tiers), spec ``password-reset``
"開啟時檢查連結不消耗連結" (all scenarios), the check half of "重設連結三十分鐘內有效且只能
用一次" and "每個帳號同一時間只有一條可用的連結", and spec ``csrf-protection`` "一次性連結的
兩個端點只收 JSON". Links are written by ``tests/factories`` with times relative to the
real clock, so nothing sleeps; the service-level time tests with an injected ``now`` are in
``test_password_link_service.py``. Nothing under ``app`` is replaced.
"""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.tokens import new_opaque_token
from tests.factories.accounts import add_password_link, add_user, reload_user
from tests.support.password_reset import (
    LINK_CHECKS_PATH,
    check_link,
    link_by_value,
    redeem_link,
)
from tests.support.registration import masked

pytestmark = pytest.mark.integration

UNUSABLE_MESSAGE = "This link can no longer be used. Please request a new one."


def _unusable(response: httpx.Response) -> None:
    assert response.status_code == 400, response.text
    envelope = response.json()
    assert (envelope["success"], envelope["code"], envelope["data"]) == (
        False,
        "ACCOUNT_LINK_UNUSABLE",
        None,
    )
    assert envelope["message"] == UNUSABLE_MESSAGE
    assert "set-cookie" not in response.headers


async def test_checking_repeatedly_does_not_use_the_link(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)

    checks = [await check_link(client, raw) for _ in range(3)]
    redeemed = await redeem_link(client, raw)

    for response in checks:
        assert response.status_code == 200, response.text
        assert response.json()["data"] == {"purpose": "reset"}
        assert "set-cookie" not in response.headers
    assert redeemed.status_code == 200, redeemed.text


async def test_a_check_writes_nothing(client: httpx.AsyncClient, account_db: AsyncSession) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)
    before = await reload_user(account_db, user.id)
    hashed, version = before.hashed_password, before.credential_version

    assert (await check_link(client, raw)).status_code == 200

    link = await link_by_value(account_db, raw)
    assert (link.used_at, link.invalidated_at) == (None, None)
    after = await reload_user(account_db, user.id)
    assert (after.hashed_password, after.credential_version) == (hashed, version)


async def test_failed_checks_look_the_same_and_carry_no_purpose(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-03-S34] Failed checks look the same and carry no purpose."""

    owner = await add_user(account_db, email="owner@example.com")
    invitee = await add_user(account_db, email="invitee@example.com", plain=None)
    used = await add_user(account_db, email="used@example.com")
    long_ago = datetime.now(UTC) - timedelta(minutes=31)
    expired = await add_password_link(account_db, owner, created_at=long_ago)
    invalidated = await add_password_link(account_db, invitee, purpose="invite", invalidated=True)
    spent = await add_password_link(account_db, used, used=True)

    responses = [
        await check_link(client, value)
        for value in (new_opaque_token(), expired, spent, invalidated)
    ]

    for response in responses:
        _unusable(response)
        for word in (b"reset", b"invite", b"purpose"):
            assert word not in response.content
    first = masked(responses[0])
    assert all(masked(response) == first for response in responses[1:])


@pytest.mark.parametrize(
    "state",
    [{"is_active": False}, {"anonymized": True}],
    ids=["disabled", "anonymised"],
)
async def test_an_account_that_may_not_sign_in_makes_its_link_unusable(
    client: httpx.AsyncClient, account_db: AsyncSession, state: dict[str, bool]
) -> None:
    user = await add_user(account_db, **state)
    hashed = user.hashed_password
    raw = await add_password_link(account_db, user)

    _unusable(await check_link(client, raw))
    _unusable(await redeem_link(client, raw))

    assert (await reload_user(account_db, user.id)).hashed_password == hashed
    link = await link_by_value(account_db, raw)
    assert (link.used_at, link.invalidated_at) == (None, None)


async def test_a_reset_link_works_until_thirty_minutes_have_passed(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-03-S37] A reset link works until thirty minutes have passed."""

    user = await add_user(account_db)
    now = datetime.now(UTC)
    fresh = await add_password_link(account_db, user, created_at=now - timedelta(minutes=29))
    other = await add_user(account_db, email="other@example.com")
    stale = await add_password_link(account_db, other, created_at=now - timedelta(minutes=31))

    assert (await check_link(client, fresh)).json()["data"] == {"purpose": "reset"}
    _unusable(await check_link(client, stale))


async def test_an_invitee_link_works_for_twenty_four_hours(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    now = datetime.now(UTC)
    early = await add_user(account_db, email="early@example.com", plain=None)
    late = await add_user(account_db, email="late@example.com", plain=None)
    fresh = await add_password_link(
        account_db, early, purpose="invite", created_at=now - timedelta(hours=23)
    )
    stale = await add_password_link(
        account_db, late, purpose="invite", created_at=now - timedelta(hours=25)
    )

    assert (await check_link(client, fresh)).json()["data"] == {"purpose": "invite"}
    _unusable(await check_link(client, stale))


async def test_a_used_link_cannot_be_checked_again(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[01-03-S13] A used link cannot be checked again."""

    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)
    assert (await redeem_link(client, raw)).status_code == 200

    _unusable(await check_link(client, raw))


@pytest.mark.parametrize(
    "body",
    [{}, {"token": ""}, {"token": "x" * 513}, {"token": "x", "purpose": "invite"}],
    ids=["missing", "empty", "too-long", "extra-purpose"],
)
async def test_the_token_is_validated_before_any_lookup(
    client: httpx.AsyncClient, account_db: AsyncSession, body: dict[str, str]
) -> None:
    response = await client.post(LINK_CHECKS_PATH, json=body)

    assert response.status_code == 422, response.text
    assert response.json()["code"] == "VALIDATION_FAILED"


async def test_a_512_character_value_that_matches_nothing_is_unusable(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _unusable(await check_link(client, "x" * 512))


async def test_a_value_with_any_characters_is_looked_up_not_refused(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    _unusable(await check_link(client, "not a link value / ?#&"))


async def test_the_check_accepts_only_json(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    response = await client.post(
        LINK_CHECKS_PATH,
        content=b"token=abc",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )

    assert response.status_code == 422
    assert response.json()["code"] == "VALIDATION_FAILED"
