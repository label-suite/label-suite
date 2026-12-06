"""Integration tests for ``deleteUser`` (spec 06-01, account-deletion task 3.3).

Through the harness app on the test database: deleting an inactive account answers
``204`` with no body and leaves it readable as code only; codes are fixed per account
and differ between accounts; an active account, the Seeder admin, an unknown ID and a
malformed one are refused. The redraw on a taken code is checked on the service with an
injected ``code_source`` (design D5).
"""

import re
import uuid
from collections.abc import Iterator

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import User
from app.modules.account.service import SessionService, UserDeletionService
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user, reload_user
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.users import USERS_PATH, admin, audit_rows, user_path

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
CODE = re.compile(r"[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}")
NOT_DEACTIVATED = {
    "zh-TW": "帳號未停用，無法刪除",
    "en": "This account isn't deactivated, so it can't be deleted",
}


async def _delete(browser: Browser, user_id: object, **kwargs: object) -> httpx.Response:
    return await browser.request("DELETE", user_path(user_id), csrf=True, **kwargs)


async def _inactive(db: AsyncSession, email: str = "ann@example.com") -> User:
    return await add_user(db, email=email, name="Ann Lin", is_active=False)


async def test_deleting_an_inactive_account_leaves_only_its_code(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S64] ``204`` with no body; the account reads as ``deleted``, code only."""
    browser, _ = await admin(audit_client, audit_db)
    b = await _inactive(audit_db)

    response = await _delete(browser, b.id)
    single = await browser.request("GET", user_path(b.id))
    listed = await browser.request("GET", USERS_PATH)

    assert (response.status_code, response.content) == (204, b"")
    data = single.json()["data"]
    code = data["deletedCode"]
    assert data == {
        "id": str(b.id),
        "name": None,
        "email": None,
        "role": "user",
        "status": "deleted",
        "createdAt": data["createdAt"],
        "isSeeder": False,
        "passwordSetupPending": False,
        "setupMailUnsent": False,
        "deletedCode": code,
    }
    assert data["createdAt"].startswith(b.created_at.strftime("%Y-%m-%dT%H:%M:%S"))
    assert CODE.fullmatch(code)
    for text in ("Ann Lin", "ann@example.com", "已刪除的使用者", "@invalid"):
        assert text not in single.text
    assert str(b.id) not in [item["id"] for item in listed.json()["data"]["items"]]


async def test_codes_are_fixed_per_account_and_differ_between_accounts(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    b = await _inactive(audit_db, "bee@example.com")
    c = await _inactive(audit_db, "cee@example.com")
    for user in (b, c):
        assert (await _delete(browser, user.id)).status_code == 204

    reads = [
        {
            item["id"]: item["deletedCode"]
            for item in (
                await browser.request("GET", USERS_PATH, params={"status": "deleted"})
            ).json()["data"]["items"]
        }
        for _ in range(2)
    ]

    assert reads[0] == reads[1]
    assert reads[0][str(b.id)] != reads[0][str(c.id)]


def _codes(*codes: str) -> Iterator[str]:
    yield from codes


async def test_a_taken_code_is_drawn_again(audit_db: AsyncSession) -> None:
    """Spec "短碼撞號時重抽": the first draw is taken, so a second one is used."""
    actor = await add_user(audit_db, email="admin@example.com", role="super_admin")
    c = await add_user(
        audit_db, email="cee@example.com", is_active=False, anonymized=True, deleted_code="7KQ2MX"
    )
    b = await _inactive(audit_db)
    draws = _codes("7KQ2MX", "R4TW9P")
    sessions = SessionService(audit_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    service = UserDeletionService(audit_db, sessions=sessions, code_source=lambda: next(draws))

    await service.delete(Principal(user_id=actor.id, session_id=actor.id, role="super_admin"), b.id)

    assert (await reload_user(audit_db, b.id)).anonymized_code == "R4TW9P"
    assert (await reload_user(audit_db, c.id)).anonymized_code == "7KQ2MX"


@pytest.mark.parametrize("language", ["zh-TW", "en"])
async def test_an_active_account_is_not_deleted(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, language: str
) -> None:
    """[06-01-S66] ``409 ACCOUNT_USER_NOT_DEACTIVATED`` in the asked language."""
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="ann@example.com", name="Ann Lin")

    response = await _delete(browser, b.id, headers={"Accept-Language": language})

    body = assert_error(response, 409, "ACCOUNT_USER_NOT_DEACTIVATED")
    assert body["message"] == NOT_DEACTIVATED[language]
    assert response.headers["content-language"] == language
    stored = await reload_user(audit_db, b.id)
    assert (stored.is_active, stored.name, stored.email) == (True, "Ann Lin", "ann@example.com")
    assert await audit_rows(audit_db, b.id) == []


async def test_an_account_activated_again_before_the_deletion_is_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S68] Deactivated, then activated by another administrator: ``409``."""
    browser, _ = await admin(audit_client, audit_db)
    other, _ = await admin(audit_client, audit_db, email="other@example.com")
    b = await add_user(audit_db, email="ann@example.com")
    for status in ("inactive", "active"):
        changed = await other.request(
            "PUT", user_path(b.id, "/account-status"), json={"status": status}, csrf=True
        )
        assert changed.status_code == 200, changed.text

    response = await _delete(browser, b.id)

    assert_error(response, 409, "ACCOUNT_USER_NOT_DEACTIVATED")
    assert (await reload_user(audit_db, b.id)).is_active is True
    assert "user.deleted" not in [row.action for row in await audit_rows(audit_db, b.id)]


async def test_the_seeder_admin_is_not_deleted(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "刪除 Seeder 管理員": ``409 ACCOUNT_SEEDER_PROTECTED``, nothing changes."""
    browser, _ = await admin(audit_client, audit_db)
    seeder = await add_user(
        audit_db, email="seed@example.com", name="Seed", role="super_admin", is_seeder=True
    )

    response = await _delete(browser, seeder.id)

    assert_error(response, 409, "ACCOUNT_SEEDER_PROTECTED")
    stored = await reload_user(audit_db, seeder.id)
    assert (stored.is_active, stored.is_seeder, stored.name, stored.email) == (
        True,
        True,
        "Seed",
        "seed@example.com",
    )
    assert stored.anonymized_code is None
    assert await audit_rows(audit_db, seeder.id) == []


async def test_an_unknown_or_malformed_account_is_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "刪除不存在的帳號": ``404`` like an unknown route, then ``422``."""
    browser, _ = await admin(audit_client, audit_db)

    unknown = await _delete(browser, uuid.uuid4())
    malformed = await _delete(browser, "not-a-uuid")

    body = assert_error(unknown, 404, "NOT_FOUND")
    route = assert_error(await browser.request("GET", "/api/v1/no-such-route"), 404, "NOT_FOUND")
    assert body["message"] == route["message"]
    assert_error(malformed, 422, "VALIDATION_FAILED")
    assert await audit_rows(audit_db) == []
