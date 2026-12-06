"""Integration tests for reading deleted accounts (spec 06-01, account-deletion task 3.1).

A deleted account is anonymised in place: the list hides it unless ``status=deleted``,
a keyword never matches it (not even its stored stand-in name or Email), and reading it
answers ``200`` with only its deletion code. Only an account that does not exist reads
as ``404``. Deleted accounts are made with the factory's ``anonymized=True``; the
deletion itself is covered from task 3.3 on.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.modules.account.models import User
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_user
from tests.support.users import MANAGED_USER_KEYS, USERS_PATH, admin, user_path

pytestmark = pytest.mark.integration

CODE = "7KQ2MX"
DELETED_AT = datetime(2026, 12, 6, 3, 15, tzinfo=UTC)


async def _deleted(db: AsyncSession, *, code: str = CODE) -> User:
    """Add a deleted account the way a deletion leaves it: inactive, renamed, coded."""
    user = await add_user(
        db,
        email="ann.lin@example.com",
        name="已刪除的使用者",
        is_active=False,
        anonymized=True,
        deleted_code=code,
    )
    await set_user(db, user.id, email=f"deleted-{user.id}@invalid")
    return user


async def _items(browser: Browser, **params: Any) -> list[dict[str, Any]]:
    response = await browser.request("GET", USERS_PATH, params=params)
    assert response.status_code == 200, response.text
    items: list[dict[str, Any]] = response.json()["data"]["items"]
    return items


async def test_the_default_list_does_not_hold_deleted_accounts(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S73] Without ``status`` the list holds active and inactive accounts only."""
    browser, _ = await admin(client, account_db)
    b = await _deleted(account_db)
    c = await add_user(account_db, email="cee@example.com", is_active=False)

    response = await browser.request("GET", USERS_PATH)

    ids = [item["id"] for item in response.json()["data"]["items"]]
    assert str(c.id) in ids
    assert str(b.id) not in ids
    assert response.json()["data"]["total"] == 2


async def test_status_deleted_lists_only_deleted_accounts_with_ten_keys(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S82] ``status=deleted`` lists only the deleted account, code only."""
    browser, _ = await admin(client, account_db)
    b = await _deleted(account_db)
    await add_user(account_db, email="cee@example.com", is_active=False)

    response = await browser.request("GET", USERS_PATH, params={"status": "deleted"})

    data = response.json()["data"]
    assert data["total"] == 1
    assert [set(item) for item in data["items"]] == [MANAGED_USER_KEYS]
    item = data["items"][0]
    assert item["id"] == str(b.id)
    assert (item["name"], item["email"], item["status"], item["deletedCode"]) == (
        None,
        None,
        "deleted",
        CODE,
    )
    assert (item["isSeeder"], item["passwordSetupPending"], item["setupMailUnsent"]) == (
        False,
        False,
        False,
    )
    for text in ("已刪除的使用者", "@invalid", "Ann Lin"):
        assert text not in response.text


async def test_no_deleted_account_is_an_empty_page(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """[06-01-S83] With no deleted account, ``status=deleted`` is an empty ``200``."""
    browser, _ = await admin(client, account_db)
    await add_user(account_db, email="cee@example.com", is_active=False)

    response = await browser.request("GET", USERS_PATH, params={"status": "deleted"})

    assert response.status_code == 200
    assert (response.json()["data"]["items"], response.json()["data"]["total"]) == ([], 0)


@pytest.mark.parametrize("keyword", ["lin", "已刪除", "invalid"])
@pytest.mark.parametrize("status", ["deleted", None])
async def test_a_keyword_never_matches_a_deleted_account(
    client: httpx.AsyncClient, account_db: AsyncSession, keyword: str, status: str | None
) -> None:
    """[06-01-S84] Neither the old name nor the stored stand-in values match."""
    browser, _ = await admin(client, account_db, name="Root")
    b = await _deleted(account_db)
    params = {"q": keyword} | ({"status": status} if status else {})

    items = await _items(browser, **params)

    assert str(b.id) not in [item["id"] for item in items]
    if status == "deleted":
        assert items == []


async def test_accounts_that_are_not_deleted_have_no_code(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)
    await add_user(account_db, email="bee@example.com")
    await add_user(account_db, email="cee@example.com", is_active=False)

    items = await _items(browser)

    assert len(items) == 3
    assert all(item["deletedCode"] is None for item in items)
    assert all(isinstance(item["name"], str) and isinstance(item["email"], str) for item in items)


async def test_an_unknown_status_is_422(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, _ = await admin(client, account_db)

    response = await browser.request("GET", USERS_PATH, params={"status": "removed"})

    assert_error(response, 422, "VALIDATION_FAILED")


async def test_a_deleted_account_and_its_changes_can_be_read(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "已刪除的帳號可以讀取": both reads answer ``200``."""
    browser, me = await admin(audit_client, audit_db)
    x = await _deleted(audit_db)
    entry = AuditEntry(
        action="user.deleted",
        target_type="user",
        target_id=str(x.id),
        actor=AuditActor.user(me.id, "super_admin"),
    )
    assert AuditRecorder(clock=lambda: DELETED_AT).record(audit_db, entry) is not None
    await audit_db.commit()

    single = await browser.request("GET", user_path(x.id))
    changes = await browser.request("GET", user_path(x.id, "/account-changes"))

    assert single.status_code == 200, single.text
    data = single.json()["data"]
    assert (data["status"], data["name"], data["email"], data["deletedCode"]) == (
        "deleted",
        None,
        None,
        CODE,
    )
    assert changes.status_code == 200, changes.text
    first = changes.json()["data"]["items"][0]
    assert (first["action"], first["changes"]) == ("deleted", [])


UNKNOWN_TARGET: list[tuple[str, str, dict[str, Any] | None]] = [
    ("GET", "", None),
    ("PUT", "", {"name": "Ann", "email": "ann@example.com", "role": "user"}),
    ("PUT", "/account-status", {"status": "inactive"}),
    ("POST", "/password-setup-mails", {}),
    ("GET", "/account-changes", None),
    ("DELETE", "", None),
]
"""Each operation on one account, as (method, path suffix, JSON body)."""


@pytest.mark.parametrize(("method", "suffix", "body"), UNKNOWN_TARGET)
async def test_an_account_that_does_not_exist_is_not_found(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    method: str,
    suffix: str,
    body: dict[str, Any] | None,
) -> None:
    """Spec "不存在的帳號回找不到": ``404`` with the same message as an unknown route."""
    browser, _ = await admin(audit_client, audit_db)
    path = user_path(uuid.uuid4(), suffix)

    response = await browser.request(method, path, json=body, csrf=method != "GET")

    error = assert_error(response, 404, "NOT_FOUND")
    unknown_route = await browser.request("GET", "/api/v1/no-such-route")
    assert error["message"] == assert_error(unknown_route, 404, "NOT_FOUND")["message"]
