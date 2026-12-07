"""Unit tests for the profile-settings errors (api-contract §共用約定, system-design D10, D12).

Each error's status, code and message key follow ``api-contract.md``. The write conflict
is also raised through a bare app with the real exception handlers and locale middleware,
because no HTTP request can place a second write between a read and a write without
replacing an object of the app (design P-D4).
"""

from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI

from app.core.errors import AppError, register_exception_handlers
from app.core.i18n import MessageCatalog
from app.core.middleware import LocaleMiddleware
from app.modules.account.service import (
    AccountUpdateConflictError,
    CurrentPasswordInvalidError,
    GoogleAccountUnchangedError,
    GoogleChangeFailedError,
    ReauthLimitedError,
)


@pytest.mark.parametrize(
    ("error", "status", "code", "key"),
    [
        (
            CurrentPasswordInvalidError(),
            400,
            "ACCOUNT_CURRENT_PASSWORD_INVALID",
            "account.current_password_invalid",
        ),
        (ReauthLimitedError(), 429, "ACCOUNT_REAUTH_LIMITED", "account.reauth_limited"),
        (AccountUpdateConflictError(), 409, "ACCOUNT_UPDATE_CONFLICT", "account.update_conflict"),
        (
            GoogleChangeFailedError(),
            400,
            "ACCOUNT_GOOGLE_CHANGE_FAILED",
            "account.google_change_failed",
        ),
        (
            GoogleAccountUnchangedError(),
            409,
            "ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED",
            "account.google_account_unchanged",
        ),
    ],
)
def test_each_profile_error_has_the_contract_status_code_and_key(
    error: AppError, status: int, code: str, key: str
) -> None:
    assert isinstance(error, AppError)
    assert (error.status_code, error.code, error.message_key) == (status, code, key)
    assert error.params == {}


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    app = FastAPI()
    catalog = MessageCatalog.load()
    app.state.message_catalog = catalog
    register_exception_handlers(app)

    @app.put("/api/v1/conflict")
    async def conflict() -> None:
        raise AccountUpdateConflictError

    @app.put("/api/v1/limited")
    async def limited() -> None:
        raise ReauthLimitedError

    app.add_middleware(LocaleMiddleware, catalog=catalog)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
        yield http


@pytest.mark.parametrize(
    ("language", "message"),
    [
        ("zh-TW", "平台暫時沒有回應，請稍後再試。"),
        ("en", "The platform is not responding. Please try again later."),
    ],
)
async def test_01_04_s104_a_write_conflict_is_a_409_with_the_unavailable_sentence(
    client: httpx.AsyncClient, language: str, message: str
) -> None:
    """[01-04-S104] A write conflict answers 409 with the "not responding" sentence."""
    response = await client.put("/api/v1/conflict", headers={"Accept-Language": language})

    body = response.json()
    assert response.status_code == 409
    assert (body["code"], body["message"]) == ("ACCOUNT_UPDATE_CONFLICT", message)
    assert body["data"] is None
    assert body["errors"] is None


async def test_the_reauth_limit_carries_no_retry_after(client: httpx.AsyncClient) -> None:
    response = await client.put("/api/v1/limited", headers={"Accept-Language": "en"})

    assert response.status_code == 429
    assert "retry-after" not in response.headers
    assert response.json()["message"] == "Too many attempts. Try again in 30 minutes."
