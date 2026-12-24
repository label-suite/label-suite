"""Integration tests for the order of ``listUsers`` (spec 06-01 §帳號列表 第 12、13 條; #1372)."""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import Engine, event
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_user
from tests.support.users import USERS_PATH, add_accounts, admin, audit_rows, member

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
    await add_user(account_db, email="canary-ann@example.com", name="CANARY-Ann Lin")

    refused = await browser.request("GET", USERS_PATH, params={"sort": sort})
    client.cookies.clear()
    signed_out = await client.get(USERS_PATH, params={"sort": sort})

    assert_error(refused, 403, "PERMISSION_DENIED")
    assert_error(signed_out, 401, "AUTH_REQUIRED")
    for response in (refused, signed_out):
        for text in ("canary-ann@example.com", "CANARY-Ann Lin", "sort", "literal_error"):
            assert text not in response.text


# --- the order ------------------------------------------------------------------------

MADE = datetime(2026, 12, 1, tzinfo=UTC)
PEOPLE = (
    ("陳思妤", "chen@example.com", 3),
    ("Amy", "zoe@example.com", 1),
    ("丁語彤", "ding@example.com", 5),
    ("林佳蓉", "bei@example.com", 2),
    ("bob", "abe@example.com", 4),
)
"""Name, Email and the day of making of five accounts, in no order of any column."""


async def _people(db: AsyncSession) -> None:
    for name, email, day in PEOPLE:
        user = await add_user(db, email=email, name=name)
        await set_user(db, user.id, created_at=MADE + timedelta(days=day))


async def _listed(browser: Browser, **params: object) -> list[str]:
    """Return the names of the platform members on the page asked for."""
    response = await browser.request("GET", USERS_PATH, params={"role": "user"} | params)
    assert response.status_code == 200, response.text
    return [item["name"] for item in response.json()["data"]["items"]]


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("name.asc", ["Amy", "bob", "丁語彤", "林佳蓉", "陳思妤"]),
        ("name.desc", ["陳思妤", "林佳蓉", "丁語彤", "bob", "Amy"]),
        ("email.asc", ["bob", "林佳蓉", "陳思妤", "丁語彤", "Amy"]),
        ("email.desc", ["Amy", "丁語彤", "陳思妤", "林佳蓉", "bob"]),
        ("created_at.asc", ["Amy", "林佳蓉", "陳思妤", "bob", "丁語彤"]),
        ("created_at.desc", ["丁語彤", "bob", "陳思妤", "林佳蓉", "Amy"]),
    ],
)
async def test_each_column_sorts_the_whole_list_both_ways(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str, expected: list[str]
) -> None:
    browser, _ = await admin(client, account_db)
    await _people(account_db)

    whole = await _listed(browser, sort=sort)
    pages = [await _listed(browser, sort=sort, limit=2, offset=offset) for offset in (0, 2, 4)]

    assert whole == expected
    assert [name for page in pages for name in page] == expected


@pytest.mark.parametrize("language", ["zh-TW", "en"])
async def test_names_go_by_digits_letters_and_strokes_in_every_language(
    client: httpx.AsyncClient, account_db: AsyncSession, language: str
) -> None:
    """[06-01-S105] 姓名依數字、英文、筆劃排序."""
    browser, _ = await admin(client, account_db)
    await _people(account_db)
    await add_user(account_db, email="two@example.com", name="2 號")

    response = await browser.request(
        "GET",
        USERS_PATH,
        params={"sort": "name.asc", "role": "user"},
        headers={"Accept-Language": language},
    )

    names = [item["name"] for item in response.json()["data"]["items"]]
    assert names == ["2 號", "Amy", "bob", "丁語彤", "林佳蓉", "陳思妤"]


async def test_emails_go_by_letters_whatever_case_they_were_typed_in(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S106] 電子郵件排序不分大小寫."""
    browser, _ = await admin(audit_client, audit_db)
    for typed in ("Bob@example.com", "amy@example.com", "carl@example.com"):
        made = await browser.request(
            "POST",
            USERS_PATH,
            json={"name": "Lin", "email": typed, "role": "user"},
            csrf=True,
        )
        assert made.status_code == 201, made.text

    response = await browser.request(
        "GET", USERS_PATH, params={"sort": "email.asc", "role": "user"}
    )

    assert _emails(response) == ["amy@example.com", "bob@example.com", "carl@example.com"]


async def test_an_order_works_together_with_the_keyword_and_both_filters(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db, name="Lin 00")
    await add_accounts(account_db, 3, prefix="u")
    await add_accounts(account_db, 3, prefix="off", is_active=False)
    await add_user(account_db, email="no@example.com", name="Other", is_active=False)

    response = await browser.request(
        "GET",
        USERS_PATH,
        params={
            "q": "lin",
            "role": "user",
            "status": "inactive",
            "sort": "name.desc",
            "limit": 2,
        },
    )

    assert _emails(response) == ["off02@example.com", "off01@example.com"]
    assert response.json()["data"]["total"] == 3


async def test_past_the_end_is_an_empty_page_with_the_same_total(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)
    await add_accounts(account_db, 3, prefix="u")

    response = await browser.request("GET", USERS_PATH, params={"sort": "name.asc", "offset": 4})

    assert _emails(response) == []
    assert response.json()["data"]["total"] == 4


@pytest.mark.parametrize("page", [{}, {"offset": 40}, {"limit": 100}])
async def test_the_list_is_read_in_one_statement_and_nothing_is_written(
    client: httpx.AsyncClient, account_db: AsyncSession, page: dict[str, int]
) -> None:
    browser, _ = await admin(client, account_db)
    await add_accounts(account_db, 45, prefix="u", plain=None)
    before = len(await audit_rows(account_db))
    sent: list[str] = []

    def watch(_conn: object, _cursor: object, statement: str, *_: object) -> None:
        sent.append(" ".join(statement.split()))

    event.listen(Engine, "before_cursor_execute", watch)
    try:
        response = await browser.request("GET", USERS_PATH, params={"sort": "name.asc", **page})
    finally:
        event.remove(Engine, "before_cursor_execute", watch)

    assert response.status_code == 200
    assert response.json()["data"]["total"] == 46
    listed = [each for each in sent if "FROM users" in each and "account_session" not in each]
    assert len(listed) == 1
    assert all(each.startswith("SELECT") for each in sent)
    assert len(await audit_rows(account_db)) == before
