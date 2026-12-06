"""Integration tests for writes to a deleted account (spec 06-01, task 3.1).

Editing, activating, deactivating or resending to a deleted account answers ``409
ACCOUNT_USER_DELETED`` before any value is compared: nothing is written, no change is
recorded, no mail goes out and no link is made. Deleted accounts are made with the
factory's ``anonymized=True``; the deletion itself is covered from task 3.3 on.
"""

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import AccountPasswordToken, User
from tests.factories.accounts import add_password_link, add_user
from tests.support.browser import Browser
from tests.support.profile import assert_error, set_user
from tests.support.resend import FakeResend
from tests.support.users import USERS_PATH, admin, audit_rows, user_path

pytestmark = pytest.mark.integration

CODE = "7KQ2MX"


async def _deleted(db: AsyncSession, *, plain: str | None = "Correct-Horse-7") -> User:
    """Add an account in the state a deletion leaves it: inactive, renamed, coded."""
    user = await add_user(
        db,
        email="ann@example.com",
        name="已刪除的使用者",
        plain=plain,
        is_active=False,
        anonymized=True,
        deleted_code=CODE,
    )
    await set_user(db, user.id, email=f"deleted-{user.id}@invalid", hashed_password=None)
    return user


async def _assert_still_deleted(browser: Browser, user: User) -> None:
    response = await browser.request("GET", user_path(user.id))
    data = response.json()["data"]
    assert (data["status"], data["name"], data["email"], data["deletedCode"]) == (
        "deleted",
        None,
        None,
        CODE,
    )


async def _link_count(db: AsyncSession) -> int:
    query = select(func.count()).select_from(AccountPasswordToken)
    return int((await db.execute(query)).scalar_one())


async def test_activating_a_deleted_account_is_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S72] ``{"status": "active"}`` is ``409 ACCOUNT_USER_DELETED``."""
    browser, _ = await admin(audit_client, audit_db)
    b = await _deleted(audit_db)

    response = await browser.request(
        "PUT", user_path(b.id, "/account-status"), json={"status": "active"}, csrf=True
    )

    assert_error(response, 409, "ACCOUNT_USER_DELETED")
    await _assert_still_deleted(browser, b)
    assert await audit_rows(audit_db) == []


async def test_editing_a_deleted_account_is_refused_and_frees_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S78] The edit is refused; ``ann2@example.com`` can still be used."""
    browser, _ = await admin(audit_client, audit_db)
    b = await _deleted(audit_db)
    body = {"name": "Ann", "email": "ann2@example.com", "role": "user"}

    response = await browser.request("PUT", user_path(b.id), json=body, csrf=True)

    assert_error(response, 409, "ACCOUNT_USER_DELETED")
    await _assert_still_deleted(browser, b)
    assert await audit_rows(audit_db) == []
    created = await browser.request("POST", USERS_PATH, json=body, csrf=True)
    assert created.status_code == 201, created.text
    assert created.json()["data"]["user"]["email"] == "ann2@example.com"


@pytest.mark.parametrize("role", ["user", "super_admin"])
async def test_an_edit_that_changes_nothing_is_still_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, role: str
) -> None:
    """The check comes before any comparison, so no edit reads as "no change"."""
    browser, _ = await admin(audit_client, audit_db)
    b = await _deleted(audit_db)
    body = {"name": "已刪除的使用者", "email": f"deleted-{b.id}@invalid", "role": role}

    response = await browser.request("PUT", user_path(b.id), json=body, csrf=True)

    assert_error(response, 409, "ACCOUNT_USER_DELETED")
    assert await audit_rows(audit_db) == []


async def test_deactivating_a_deleted_account_is_refused_not_a_no_op(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S79] ``{"status": "inactive"}`` is ``409``, not a ``200`` with no change."""
    browser, _ = await admin(audit_client, audit_db)
    b = await _deleted(audit_db)

    response = await browser.request(
        "PUT", user_path(b.id, "/account-status"), json={"status": "inactive"}, csrf=True
    )

    assert_error(response, 409, "ACCOUNT_USER_DELETED")
    await _assert_still_deleted(browser, b)
    assert await audit_rows(audit_db) == []


async def test_resending_to_a_deleted_account_is_refused_without_a_mail(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    """[06-01-S80] ``409 ACCOUNT_USER_DELETED``, not ``ACCOUNT_SETUP_NOT_PENDING``."""
    browser, _ = await admin(mail_client, audit_db)
    b = await _deleted(audit_db, plain=None)
    await add_password_link(audit_db, b, purpose="invite")
    links = await _link_count(audit_db)

    response = await browser.request(
        "POST", user_path(b.id, "/password-setup-mails"), json={}, csrf=True
    )

    assert_error(response, 409, "ACCOUNT_USER_DELETED")
    assert resend.requests == []
    assert await _link_count(audit_db) == links
    assert await audit_rows(audit_db) == []
