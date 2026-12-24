"""Integration tests for the order of ``listUsers`` (spec 06-01 §帳號列表 第 12、13 條; #1372)."""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user
from tests.support.profile import assert_error
from tests.support.users import USERS_PATH, admin, member

pytestmark = pytest.mark.integration

SORTS = (
    "name.asc",
    "name.desc",
    "email.asc",
    "email.desc",
    "created_at.asc",
    "created_at.desc",
)


def _emails(response: httpx.Response) -> list[str]:
    assert response.status_code == 200, response.text
    return [item["email"] for item in response.json()["data"]["items"]]


# --- the parameter --------------------------------------------------------------------


@pytest.mark.parametrize("sort", ["role.asc", "name", "NAME.ASC", ""])
async def test_an_order_that_is_not_listed_is_refused(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    """Scenario: 名單以外的排序被拒絕."""
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", USERS_PATH, params={"sort": sort})

    body = response.json()
    assert (response.status_code, body["code"], body["data"]) == (422, "VALIDATION_FAILED", None)
    [error] = body["errors"]
    assert (error["location"], error["field"], error["code"]) == ("query", "sort", "literal_error")


@pytest.mark.parametrize("sort", SORTS)
async def test_every_listed_order_is_accepted(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", USERS_PATH, params={"sort": sort})

    assert _emails(response) == ["admin@example.com"]


async def test_without_an_order_the_newest_account_comes_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)
    for name in ("b", "a", "c"):
        await add_user(account_db, email=f"{name}@example.com")

    plain = await browser.request("GET", USERS_PATH)
    asked = await browser.request("GET", USERS_PATH, params={"sort": "created_at.desc"})

    assert _emails(plain) == [
        "c@example.com",
        "a@example.com",
        "b@example.com",
        "admin@example.com",
    ]
    assert _emails(asked) == _emails(plain)


@pytest.mark.parametrize("sort", ["role.asc", "name.asc"])
async def test_who_may_not_read_is_told_that_before_the_order_is_looked_at(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    """Scenario: 沒有權限時先回 403."""
    browser, _ = await member(client, account_db)
    await add_user(account_db, email="ann@example.com", name="Ann Lin")

    refused = await browser.request("GET", USERS_PATH, params={"sort": sort})
    client.cookies.clear()
    signed_out = await client.get(USERS_PATH, params={"sort": sort})

    assert_error(refused, 403, "PERMISSION_DENIED")
    assert_error(signed_out, 401, "AUTH_REQUIRED")
    for response in (refused, signed_out):
        for text in ("ann@example.com", "Ann Lin", "sort", "literal_error"):
            assert text not in response.text
