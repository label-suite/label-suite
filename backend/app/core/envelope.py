"""Success and error envelopes (api-agent-rules A1, A7, A8).

Routers build success envelopes with ``ok``; exception handlers and middlewares
build error responses with ``error_response``. Both fill in ``timestamp`` (UTC,
milliseconds, ``Z``) and ``traceId`` from the correlation-ID context variable.
Success messages use English. Error messages use the locale in ``scope["state"]``,
falling back to English. Services may read ``current_trace_id`` for logging but
never build envelopes.

This module also owns the correlation-ID context variable:
``CorrelationIdMiddleware`` writes it and the envelope reads it for ``traceId``.
It lives here rather than in ``app.core.middleware`` because the other
middlewares build envelopes, so the dependency only points middleware -> envelope.
"""

import uuid
from collections.abc import Mapping
from contextvars import ContextVar
from typing import TYPE_CHECKING, Any

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.clock import utc_now
from app.core.schemas import ApiResponse, ErrorDetail, ErrorResponse

if TYPE_CHECKING:
    from app.core.i18n import MessageCatalog

__all__ = [
    "SUCCESS_CODE",
    "SUCCESS_ENVELOPE_STATE_KEY",
    "SUCCESS_LOCALE",
    "correlation_id_var",
    "current_correlation_id",
    "current_trace_id",
    "error_response",
    "ok",
    "success",
]

SUCCESS_CODE = "OK"
SUCCESS_ENVELOPE_STATE_KEY = "has_success_envelope"
SUCCESS_LOCALE = "en"
_SUCCESS_MESSAGE_KEY = "common.ok"

correlation_id_var: ContextVar[str | None] = ContextVar("correlation_id", default=None)
"""The current request's correlation ID; set and reset by ``CorrelationIdMiddleware``."""


def current_correlation_id() -> str | None:
    """Return the current request's correlation ID, or ``None`` outside a request."""
    return correlation_id_var.get()


def current_trace_id() -> str:
    """Return the ``traceId`` for an envelope built now.

    Inside a request this is the correlation ID that ``CorrelationIdMiddleware``
    put on the context, which is also the ``X-Correlation-ID`` header. Outside
    one (no middleware ran) a fresh UUID4 keeps ``traceId`` non-empty.
    """
    return current_correlation_id() or str(uuid.uuid4())


def _locale(catalog: "MessageCatalog", state: Mapping[str, Any] | None) -> str:
    return catalog.effective_locale((state or {}).get("locale"))


def success[T](data: T, *, catalog: "MessageCatalog") -> ApiResponse[T]:
    """Build a success envelope around ``data`` with a fixed English message.

    Args:
        data: The endpoint payload.
        catalog: The loaded message catalog.

    Returns:
        The envelope with ``success`` true and ``code`` ``OK``.

    Raises:
        KeyError: When the English success message is missing from the catalog.
    """
    return ApiResponse(
        success=True,
        code=SUCCESS_CODE,
        message=catalog.translate(_SUCCESS_MESSAGE_KEY, SUCCESS_LOCALE),
        data=data,
        timestamp=utc_now(),
        trace_id=current_trace_id(),
    )


def ok[T](data: T, request: Request) -> ApiResponse[T]:
    """Build a success envelope for ``request``; the form routers use.

    Reads the catalog from ``request.app.state.message_catalog`` (set by
    ``create_app``). Marks the envelope so the locale middleware can label
    the success after response validation.
    """
    catalog: MessageCatalog = request.app.state.message_catalog
    envelope = success(data, catalog=catalog)
    request.scope.setdefault("state", {})[SUCCESS_ENVELOPE_STATE_KEY] = True
    return envelope


def error_response(
    status_code: int,
    code: str,
    message_key: str,
    *,
    catalog: "MessageCatalog",
    state: Mapping[str, Any] | None,
    errors: list[ErrorDetail] | None = None,
    params: Mapping[str, str] | None = None,
    headers: Mapping[str, str] | None = None,
) -> JSONResponse:
    """Build an error-envelope response.

    The body has ``success`` false, ``data`` null and ``errors`` (null unless
    given). ``Content-Language`` is set to the language actually used, so a
    response built outside ``LocaleMiddleware`` (a ``500``, a ``406``) still
    carries it. No cache may keep an error: what somebody was refused can be theirs a
    moment later, and the message depends on the request's language.

    Args:
        status_code: HTTP status.
        code: The ``UPPER_SNAKE_CASE`` error code.
        message_key: Catalog key of the localised message.
        catalog: The loaded message catalog.
        state: The request's ``scope["state"]``; its ``locale`` picks the
            message language, English when absent or unsupported.
        errors: Item-level details: ``422`` schema errors, or a ``400``
            application-rule error that names the items it refused.
        params: Named values for the message template; they reach the client,
            so never pass internal identifiers.
        headers: Extra response headers, e.g. ``Allow`` for ``405``.

    Returns:
        The JSON response.

    Raises:
        KeyError: When ``message_key`` is not in the catalog.
    """
    locale = _locale(catalog, state)
    body = ErrorResponse(
        success=False,
        code=code,
        message=catalog.translate(message_key, locale, params),
        data=None,
        timestamp=utc_now(),
        trace_id=current_trace_id(),
        errors=errors,
    )
    response = JSONResponse(
        body.model_dump(mode="json"), status_code=status_code, headers=dict(headers or {})
    )
    response.headers["Content-Language"] = locale
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["Vary"] = "Accept-Language"
    return response
