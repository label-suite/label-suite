"""Unit tests for ``register_exception_handlers`` on a bare FastAPI app (design D4).

The full assembly, middlewares and database are covered by the integration
tests; here only the handler mapping is checked: ``AppError``, Starlette's
``HTTPException`` for ``404``/``405`` (keeping ``Allow``) and
``RequestValidationError``; and which of them mark the request as already
logged (request-access-log design D2).
"""

import logging
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from starlette.exceptions import HTTPException
from starlette.responses import Response

from app.core.errors import (
    AppError,
    DatabaseUnavailableError,
    NotFoundError,
    register_exception_handlers,
)
from app.core.i18n import MessageCatalog
from app.core.log_config import install_trace_id_record_factory, is_error_logged
from app.core.middleware import CorrelationIdMiddleware
from app.core.schemas import ErrorDetail, RequestModel


class Body(RequestModel):
    display_name: str


class _RuleError(AppError):
    status_code = 400
    code = "SAMPLE_RULE_BROKEN"
    message_key = "common.validation_failed"


class _ConflictError(AppError):
    status_code = 409
    code = "SAMPLE_CONFLICT"
    message_key = "common.validation_failed"


_RULE_DETAILS = (
    ErrorDetail(location="body", field="cells.reviewer.dataset.export", code="b", message="B."),
    ErrorDetail(location="body", field="cells.annotator.task.detail.view", code="a", message="A."),
)


def _build_app() -> FastAPI:
    app = FastAPI()
    app.state.message_catalog = MessageCatalog.load()
    register_exception_handlers(app)

    @app.get("/missing")
    async def missing() -> None:
        raise NotFoundError()

    @app.get("/database")
    async def database() -> None:
        raise DatabaseUnavailableError()

    @app.get("/database-logged")
    async def database_logged() -> None:
        raise DatabaseUnavailableError(already_logged=True)

    @app.get("/teapot")
    async def teapot() -> None:
        raise HTTPException(status_code=418, detail="CANARY-detail")

    @app.get("/teapot/{name}")
    async def named_teapot(name: str) -> None:
        raise HTTPException(status_code=418)

    @app.get("/hooked")
    async def hooked() -> None:
        error = NotFoundError()
        error.response_hook = _mark_response
        raise error

    @app.get("/rule")
    async def rule() -> None:
        raise _RuleError(errors=list(_RULE_DETAILS))

    @app.get("/rule-plain")
    async def rule_plain() -> None:
        raise _RuleError()

    @app.post("/body")
    async def body(payload: Body) -> None:
        return None

    app.add_middleware(CorrelationIdMiddleware)
    return app


def _mark_response(response: Response) -> None:
    response.headers["X-Hooked"] = "yes"


class _ScopeRecorder:
    """Wraps an ASGI app and keeps every HTTP scope after the app returns."""

    def __init__(self, app: FastAPI) -> None:
        self.app = app
        self.scopes: list[dict[str, Any]] = []

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        await self.app(scope, receive, send)
        if scope["type"] == "http":
            self.scopes.append(scope)


@pytest.fixture
def recorder() -> _ScopeRecorder:
    return _ScopeRecorder(_build_app())


@pytest.fixture
async def client(recorder: _ScopeRecorder) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=recorder)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.mark.parametrize(
    ("path", "status", "code", "message"),
    [
        ("/missing", 404, "NOT_FOUND", "The requested resource was not found."),
        (
            "/database",
            503,
            "DATABASE_UNAVAILABLE",
            "The database is temporarily unavailable. Please try again later.",
        ),
    ],
)
async def test_app_error_becomes_an_error_envelope(
    client: httpx.AsyncClient, path: str, status: int, code: str, message: str
) -> None:
    response = await client.get(path)

    body = response.json()
    assert response.status_code == status
    assert body["success"] is False
    assert body["code"] == code
    assert body["message"] == message
    assert body["data"] is None
    assert body["errors"] is None


async def test_unknown_route_becomes_a_not_found_envelope(client: httpx.AsyncClient) -> None:
    response = await client.get("/no-such-resource")

    assert response.status_code == 404
    assert response.json()["code"] == "NOT_FOUND"
    assert response.json()["message"] == "The requested resource was not found."


async def test_wrong_method_becomes_a_method_not_allowed_envelope_with_allow(
    client: httpx.AsyncClient,
) -> None:
    response = await client.delete("/missing")

    assert response.status_code == 405
    assert response.json()["code"] == "METHOD_NOT_ALLOWED"
    assert response.json()["message"] == "This operation is not supported."
    assert "GET" in response.headers["Allow"]


async def test_validation_error_becomes_a_422_envelope_with_details(
    client: httpx.AsyncClient,
) -> None:
    response = await client.post("/body", json={"nickName": "CANARY-value"})

    body = response.json()
    assert response.status_code == 422
    assert body["code"] == "VALIDATION_FAILED"
    assert body["message"] == "Some fields are invalid. Please check the highlighted fields."
    assert {(e["location"], e["field"], e["code"]) for e in body["errors"]} == {
        ("body", "displayName", "missing"),
        ("body", "nickName", "extra_forbidden"),
    }
    assert "CANARY-value" not in response.text


async def test_http_exception_without_a_defined_code_becomes_internal_error(
    client: httpx.AsyncClient,
) -> None:
    response = await client.get("/teapot")

    assert response.status_code == 500
    assert response.json()["code"] == "INTERNAL_ERROR"
    assert response.json()["message"] == "Something went wrong. Please try again later."
    assert "CANARY-detail" not in response.text


async def test_unmapped_http_exception_log_escapes_the_request_path(
    client: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.ERROR)

    response = await client.get("/teapot/%1B%5B31mFORGED")

    assert response.status_code == 500
    errors = [record for record in caplog.records if record.levelno == logging.ERROR]
    assert len(errors) == 1
    message = errors[0].getMessage()
    assert "GET /teapot/\\x1b[31mFORGED" in message
    assert "\x1b" not in message


async def test_unmapped_http_exception_log_carries_the_trace_id_outside_the_message(
    client: httpx.AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.ERROR)
    install_trace_id_record_factory()

    response = await client.get("/teapot")

    errors = [record for record in caplog.records if record.levelno == logging.ERROR]
    assert len(errors) == 1
    assert getattr(errors[0], "trace_id", None) == response.json()["traceId"]
    assert "traceId=" not in errors[0].getMessage()
    assert response.json()["traceId"] not in errors[0].getMessage()


# --- already-logged marker (request-access-log design D2) -----------------------------


@pytest.mark.parametrize(
    ("path", "marked"),
    [
        ("/teapot", True),
        ("/database-logged", True),
        ("/database", False),
        ("/missing", False),
        ("/no-such-resource", False),
    ],
)
async def test_only_errors_already_logged_mark_the_request(
    client: httpx.AsyncClient, recorder: _ScopeRecorder, path: str, marked: bool
) -> None:
    await client.get(path)

    (scope,) = recorder.scopes
    assert is_error_logged(scope) is marked


def test_app_error_is_not_already_logged_by_default() -> None:
    assert AppError().already_logged is False
    assert NotFoundError().already_logged is False
    assert DatabaseUnavailableError(already_logged=True).already_logged is True


async def test_already_logged_never_reaches_the_response(client: httpx.AsyncClient) -> None:
    response = await client.get("/database-logged")

    assert response.status_code == 503
    assert set(response.json()) == {
        "success",
        "code",
        "message",
        "data",
        "timestamp",
        "traceId",
        "errors",
    }
    assert "already" not in response.text.lower()
    assert "logged" not in response.text.lower()


async def test_a_response_hook_on_the_error_adjusts_the_error_response(
    client: httpx.AsyncClient,
) -> None:
    response = await client.get("/hooked")

    assert response.status_code == 404
    assert response.json()["code"] == "NOT_FOUND"
    assert response.headers["X-Hooked"] == "yes"


def test_an_app_error_has_no_response_hook_by_default() -> None:
    assert NotFoundError().response_hook is None


# --- AppError(errors=...) (role-settings design D4) -----------------------------------


async def test_a_400_error_carries_its_details_in_order(client: httpx.AsyncClient) -> None:
    response = await client.get("/rule")

    body = response.json()
    assert response.status_code == 400
    assert body["code"] == "SAMPLE_RULE_BROKEN"
    assert body["data"] is None
    assert body["errors"] == [detail.model_dump(mode="json") for detail in _RULE_DETAILS]
    assert all(set(item) == {"location", "field", "code", "message"} for item in body["errors"])


async def test_a_400_error_without_details_has_null_errors(client: httpx.AsyncClient) -> None:
    response = await client.get("/rule-plain")

    assert response.status_code == 400
    assert response.json()["errors"] is None


def test_details_on_an_error_that_is_not_400_or_422_are_refused() -> None:
    with pytest.raises(ValueError, match="400 or 422"):
        _ConflictError(errors=list(_RULE_DETAILS))


def test_an_empty_details_sequence_is_the_same_as_none() -> None:
    assert _RuleError(errors=[]).errors is None
    assert _ConflictError(errors=[]).errors is None
    assert _RuleError().errors is None


def test_details_are_copied_into_a_tuple() -> None:
    details = list(_RULE_DETAILS)
    error = _RuleError(errors=details)
    details.clear()

    assert error.errors == _RULE_DETAILS
