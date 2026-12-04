"""Integration tests for what ``updateUser`` refuses (spec 06-01, task 3.1).

The Seeder admin and the last active system administrator cannot be demoted, an Email
another account holds cannot be taken, and a refused save writes nothing: no change and
no audit record. The three ``409`` codes carry the approved sentence in the requested
language. Requests that fail validation, name a missing account or lack the CSRF header
are refused before anything is read.
"""

import uuid

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.factories.accounts import add_user, reload_user
from tests.support.profile import assert_error
from tests.support.users import admin, audit_rows, user_path

pytestmark = pytest.mark.integration

MESSAGES = {
    "ACCOUNT_USER_EMAIL_EXISTS": ("Email 已存在", "Email already exists"),
    "ACCOUNT_SEEDER_PROTECTED": (
        "Seeder 管理員是平台部署時建立的第一位系統管理員，讓平台永遠保有一位管理者。",
        "The Seeder admin is the first system administrator, created when the platform"
        " was deployed, so the platform always has an administrator.",
    ),
    "ACCOUNT_LAST_ADMIN": (
        "平台至少要保留一位啟用中的系統管理員。",
        "The platform must keep at least one active system administrator.",
    ),
}
"""Each code's approved message: (zh-TW, en)."""


def _body(name: str = "Ann", email: str = "ann@example.com", role: str = "user") -> dict:
    return {"name": name, "email": email, "role": role}


async def test_the_seeder_admin_cannot_be_demoted(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S33] Demoting the Seeder admin is refused; the role stays."""
    browser, _ = await admin(audit_client, audit_db)
    seeder = await add_user(
        audit_db, email="seeder@example.com", name="Seed", role="super_admin", is_seeder=True
    )

    response = await browser.request(
        "PUT", user_path(seeder.id), json=_body("Seed", "seeder@example.com"), csrf=True
    )

    assert_error(response, 409, "ACCOUNT_SEEDER_PROTECTED")
    assert (await reload_user(audit_db, seeder.id)).role == "super_admin"
    assert await audit_rows(audit_db) == []


async def test_the_last_active_administrator_cannot_be_demoted(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S34] Demoting the only active system administrator is refused (no Seeder)."""
    browser, me = await admin(audit_client, audit_db)
    await add_user(audit_db, email="retired@example.com", role="super_admin", is_active=False)

    response = await browser.request(
        "PUT", user_path(me.id), json=_body(me.name, me.email), csrf=True
    )

    assert_error(response, 409, "ACCOUNT_LAST_ADMIN")
    assert (await reload_user(audit_db, me.id)).role == "super_admin"
    assert await audit_rows(audit_db) == []


async def test_an_inactive_administrator_can_be_demoted_by_the_last_active_one(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    retired = await add_user(
        audit_db, email="retired@example.com", role="super_admin", is_active=False
    )

    response = await browser.request(
        "PUT", user_path(retired.id), json=_body(retired.name, retired.email), csrf=True
    )

    assert response.status_code == 200, response.text
    assert (await reload_user(audit_db, retired.id)).role == "user"


async def test_an_email_another_account_holds_is_refused_whatever_its_case(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    await add_user(audit_db, email="taken@example.com", is_active=False)
    target = await add_user(audit_db, email="ann@example.com", name="Ann")

    response = await browser.request(
        "PUT", user_path(target.id), json=_body("Ann Lin", "Taken@Example.com"), csrf=True
    )

    assert_error(response, 409, "ACCOUNT_USER_EMAIL_EXISTS")
    stored = await reload_user(audit_db, target.id)
    assert (stored.name, stored.email) == ("Ann", "ann@example.com")
    assert await audit_rows(audit_db) == []


@pytest.mark.parametrize("code", list(MESSAGES))
@pytest.mark.parametrize(("language", "index"), [("zh-TW", 0), ("en", 1)])
async def test_each_refusal_carries_the_approved_message_in_the_requested_language(
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    code: str,
    language: str,
    index: int,
) -> None:
    browser, me = await admin(audit_client, audit_db)
    if code == "ACCOUNT_USER_EMAIL_EXISTS":
        await add_user(audit_db, email="taken@example.com")
        target = await add_user(audit_db, email="ann@example.com")
        user_id, body = target.id, _body(email="taken@example.com")
    elif code == "ACCOUNT_SEEDER_PROTECTED":
        seeder = await add_user(
            audit_db, email="seeder@example.com", role="super_admin", is_seeder=True
        )
        user_id, body = seeder.id, _body(seeder.name, seeder.email)
    else:
        user_id, body = me.id, _body(me.name, me.email)

    response = await browser.request(
        "PUT", user_path(user_id), json=body, csrf=True, headers={"Accept-Language": language}
    )

    payload = assert_error(response, 409, code)
    assert payload["message"] == MESSAGES[code][index]
    assert response.headers["Content-Language"] == language


@pytest.mark.parametrize(
    "body",
    [
        {**_body(), "isSeeder": True},
        {**_body(), "status": "inactive"},
        _body(name=" "),
        _body(name="x" * 101),
        _body(email="not-an-email"),
        _body(email=f"{'a' * 243}@example.com"),
        _body(role="annotator"),
        {"name": "Ann", "email": "ann@example.com"},
    ],
    ids=[
        "isSeeder",
        "status",
        "blank-name",
        "long-name",
        "bad-email",
        "long-email",
        "bad-role",
        "no-role",
    ],
)
async def test_an_invalid_body_is_422_and_changes_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, body: dict
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="ann@example.com", name="Ann")

    response = await browser.request("PUT", user_path(target.id), json=body, csrf=True)

    assert_error(response, 422, "VALIDATION_FAILED")
    assert (await reload_user(audit_db, target.id)).name == "Ann"
    assert await audit_rows(audit_db) == []


async def test_an_unknown_or_anonymised_account_is_not_found(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    gone = await add_user(audit_db, email="gone@example.com", anonymized=True)

    for target in (gone.id, uuid.uuid4()):
        response = await browser.request("PUT", user_path(target), json=_body(), csrf=True)
        assert_error(response, 404, "NOT_FOUND")
    assert_error(
        await browser.request("PUT", user_path("not-a-uuid"), json=_body(), csrf=True),
        422,
        "VALIDATION_FAILED",
    )


async def test_a_save_without_the_csrf_header_is_refused(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="ann@example.com", name="Ann")

    response = await browser.request("PUT", user_path(target.id), json=_body("Ann Lin"))

    assert_error(response, 403, "CSRF_FAILED")
    assert (await reload_user(audit_db, target.id)).name == "Ann"
