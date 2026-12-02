"""Who may submit a new Email (spec ``account-email-change`` "換 Email 只限已登入的本人").

The production app with a mail service configured (``registration_app``), real
authentication, CSRF and the real permission matrix, switched by ``matrix_db``. Every
refusal is checked for what was not written, mailed or counted; the success of each
system role and of an annotator is checked for exactly what it answers (Hard Rule 6).
"""

from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.accounts import PLAIN, add_user
from tests.support.browser import Browser
from tests.support.email_change import (
    CHANGES_PATH,
    change_rows,
    email_change_mails,
    mailed_token,
    submit,
)
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, signed_in, turn_off

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"


async def _amy(client: httpx.AsyncClient, db: AsyncSession, **extra: Any) -> tuple[Browser, Any]:
    return await signed_in(client, db, email=EMAIL, **extra)


def _hits(app: FastAPI) -> int:
    return len(app.state.email_change_limit_store.hits)


# --- 換 Email 只限已登入的本人 ------------------------------------------------------------


async def test_01_04_signed_out_submit_is_401(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """Without any cookie: 401 AUTH_REQUIRED, nothing written or mailed."""
    response = await registration_client.post(
        CHANGES_PATH, json={"newEmail": NEW, "currentPassword": PLAIN}
    )

    assert_error(response, 401, "AUTH_REQUIRED")
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []


async def test_without_the_csrf_header_the_submit_is_403(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
) -> None:
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, NEW, csrf=False)

    assert_error(response, 403, "CSRF_FAILED")
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 0


async def test_with_the_edit_cell_off_the_submit_is_403(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    matrix_db: AsyncEngine,
    publish: PublishSpy,
) -> None:
    browser, _ = await _amy(registration_client, account_db)
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await submit(browser, NEW)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 0


@pytest.mark.parametrize(
    ("body", "field", "code"),
    [
        ({"newEmail": NEW, "userId": "00000000-0000-4000-8000-000000000000"}, "userId", None),
        ({"newEmail": "not-an-email"}, "newEmail", "email_shape"),
        ({"newEmail": "a" * 243 + "@example.com"}, "newEmail", "email_too_long"),
        ({"newEmail": NEW, "currentPassword": ""}, "currentPassword", "string_too_short"),
        ({"newEmail": NEW, "currentPassword": "x" * 1025}, "currentPassword", "string_too_long"),
        ({}, "newEmail", "missing"),
    ],
)
async def test_an_undeclared_or_malformed_field_is_422(
    registration_app: FastAPI,
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    body: dict[str, Any],
    field: str,
    code: str | None,
) -> None:
    """A body with an account identifier or a bad field is 422; nothing happens."""
    other = await add_user(account_db, email="other@example.com")
    browser, _ = await _amy(registration_client, account_db)
    body = {"currentPassword": PLAIN, **body}
    if "userId" in body:
        body["userId"] = str(other.id)

    response = await browser.request("POST", CHANGES_PATH, json=body, csrf=True)

    envelope = assert_error(response, 422, "VALIDATION_FAILED")
    [error] = [e for e in envelope["errors"] if e["field"] == field]
    assert error["code"] == (code or "extra_forbidden")
    assert await change_rows(account_db) == []
    assert email_change_mails(publish) == []
    assert _hits(registration_app) == 0


@pytest.mark.parametrize(
    ("role", "is_seeder"), [("user", False), ("super_admin", False), ("super_admin", True)]
)
async def test_every_system_role_changes_its_own_email_alike(
    registration_client: httpx.AsyncClient,
    account_db: AsyncSession,
    publish: PublishSpy,
    role: str,
    is_seeder: bool,
) -> None:
    """Platform member, administrator and Seeder administrator: 201, only their own data."""
    browser, user = await _amy(registration_client, account_db, role=role, is_seeder=is_seeder)

    response = await submit(browser, NEW)

    assert response.status_code == 201
    assert response.json()["data"] == {"email": NEW, "resendAvailableInSeconds": 60}
    [row] = await change_rows(account_db)
    assert row.user_id == user.id


async def test_an_annotators_answer_holds_no_task_or_token_data(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    """[答案隔離] A platform member's answer has exactly two keys and no token or task data."""
    browser, _ = await _amy(registration_client, account_db)

    response = await submit(browser, NEW)

    data = response.json()["data"]
    assert set(data) == {"email", "resendAvailableInSeconds"}
    text = response.text
    for word in (
        "token",
        "tokenHash",
        "expiresAt",
        "answer",
        "groundTruth",
        "testSet",
        "task",
        "dataset",
        mailed_token(publish),
        EMAIL,
    ):
        assert word not in text
