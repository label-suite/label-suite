"""The place of a deleted account tells nothing of who it was (spec 06-01, Q24; #1372, D1).

Its old name and Email are gone and stand-ins are stored in their place; neither may show in the
order, in what decides between accounts alike, or in what a keyword finds.
"""

from datetime import UTC, datetime, timedelta
from typing import Any, get_args

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.account.schemas import UserListSort
from tests.factories.accounts import add_user
from tests.integration.conftest import reset_audit_schema
from tests.support.browser import Browser
from tests.support.profile import set_user
from tests.support.users import USERS_PATH, add_accounts, admin, user_path

pytestmark = pytest.mark.integration

SORTS = get_args(UserListSort)
MADE = datetime(2026, 12, 1, tzinfo=UTC)
WITHOUT_A_VALUE = ("name.asc", "name.desc", "email.asc", "email.desc")


async def _read(browser: Browser, **params: Any) -> dict[str, Any]:
    response = await browser.request("GET", USERS_PATH, params=params)
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def _codes(browser: Browser, sort: str, **params: Any) -> list[str]:
    """Return the codes of the deleted accounts, in order."""
    data = await _read(browser, status="deleted", sort=sort, **params)
    assert all(item["name"] is item["email"] is None for item in data["items"])
    return [item["deletedCode"] for item in data["items"]]


async def test_two_pages_of_deleted_accounts_hold_each_of_them_once(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S107] 已刪除的帳號依姓名排序時順序固定."""
    browser, _ = await admin(client, account_db)
    gone = await add_accounts(
        account_db, 25, prefix="gone", is_active=False, anonymized=True, plain=None
    )
    for user in gone:
        await set_user(
            account_db, user.id, name="已刪除的使用者", email=f"deleted-{user.id}@invalid"
        )
    everyone = {user.anonymized_code for user in gone}

    orders = []
    for sort in WITHOUT_A_VALUE:
        first = await _codes(browser, sort)
        second = await _codes(browser, sort, offset=20)
        assert (len(first), len(second)) == (20, 5)
        assert {*first, *second} == everyone
        orders.append(first + second)

    assert orders == [orders[0]] * 4


PLACES = (
    # Seen of a deleted account: its code, when it was made, and its role.
    ("7AAAAA", 0, "user"),
    ("4AAAAA", 0, "user"),
    ("9AAAAA", 0, "super_admin"),
    ("2AAAAA", 1, "user"),
    ("8AAAAA", 1, "user"),
    ("5AAAAA", 2, "super_admin"),
)
OLDEST_FIRST = ["9AAAAA", "4AAAAA", "7AAAAA", "2AAAAA", "8AAAAA", "5AAAAA"]
NEWEST_FIRST = ["5AAAAA", "2AAAAA", "8AAAAA", "9AAAAA", "4AAAAA", "7AAAAA"]
EXPECTED = {sort: NEWEST_FIRST for sort in SORTS} | {"created_at.asc": OLDEST_FIRST}
OLD_NAMES = ("CANARY-ada", "CANARY-bea", "CANARY-cleo", "CANARY-dina", "CANARY-ella", "CANARY-fay")
"""Looked for in whole responses, so none may fit into a random identifier: ``bea`` alone would."""


async def _deleted_people(
    browser: Browser, db: AsyncSession, names: tuple[str, ...]
) -> dict[str, User]:
    """Delete six people through the endpoint, then give each what is seen of ``PLACES``."""
    found = {}
    for name, (code, day, role) in zip(names, PLACES, strict=True):
        user = await add_user(
            db, email=f"{name.lower()}@example.com", name=name, role=role, is_active=False
        )
        gone = await browser.request("DELETE", user_path(user.id), csrf=True)
        assert gone.status_code == 204, gone.text
        await set_user(db, user.id, created_at=MADE + timedelta(days=day), anonymized_code=code)
        found[code] = user
    return found


async def _every_order(browser: Browser) -> dict[str, list[str]]:
    return {sort: await _codes(browser, sort) for sort in SORTS}


async def test_the_order_does_not_tell_who_a_deleted_account_was(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 已刪除的帳號順序不透露原本是誰.

    The two groups are alike in all that is seen, on databases of their own; only the old names
    and Emails are the other way round. Then the stand-ins of one group are changed.
    """
    orders = []
    for names in (OLD_NAMES, OLD_NAMES[::-1]):
        await audit_db.rollback()
        await reset_audit_schema(migrated_engine)
        browser, _ = await admin(audit_client, audit_db, name="Root")
        people = await _deleted_people(browser, audit_db, names)
        orders.append(await _every_order(browser))
        text = (await browser.request("GET", USERS_PATH, params={"status": "deleted"})).text
        for value in (*OLD_NAMES, "@example.com", "已刪除", "@invalid"):
            assert value.lower() not in text.lower()

    for turn, codes in enumerate((sorted(people), sorted(people, reverse=True))):
        for place, code in enumerate(codes):
            stand_in = {"name": f"{place} stand-in", "email": f"{place}-{turn}@invalid"}
            await set_user(audit_db, people[code].id, **stand_in)
        orders.append(await _every_order(browser))

    assert orders == [EXPECTED] * 4


async def test_no_order_lets_a_keyword_find_a_deleted_account(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Scenario: 以已刪除帳號的舊資料搜尋時換排序也找不到."""
    browser, _ = await admin(audit_client, audit_db, name="Root")
    b = await add_user(
        audit_db, email="canary-ann.lin@example.com", name="CANARY-Ann Lin", is_active=False
    )
    assert (await browser.request("DELETE", user_path(b.id), csrf=True)).status_code == 204
    stand_in = (await audit_db.execute(select(User.name, User.email).where(User.id == b.id))).one()
    values = ("CANARY-Ann Lin", "canary-ann.lin@example.com", stand_in.name, stand_in.email)
    assert len(set(values)) == 4

    for keyword in values:
        for sort in SORTS:
            for status in ({}, {"status": "deleted"}):
                response = await browser.request(
                    "GET", USERS_PATH, params={"q": keyword, "sort": sort, **status}
                )
                data = response.json()["data"]
                assert (response.status_code, data["items"], data["total"]) == (200, [], 0)
                assert not [value for value in values if value.lower() in response.text.lower()]


@pytest.mark.parametrize("sort", SORTS)
async def test_deleted_accounts_are_in_no_order_unless_asked_for(
    client: httpx.AsyncClient, account_db: AsyncSession, sort: str
) -> None:
    browser, _ = await admin(client, account_db)
    await add_accounts(account_db, 2, prefix="here")
    await add_accounts(account_db, 2, prefix="gone", is_active=False, anonymized=True)

    data = await _read(browser, sort=sort)

    assert data["total"] == len(data["items"]) == 3
    assert {item["status"] for item in data["items"]} == {"active"}
