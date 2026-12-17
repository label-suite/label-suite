"""Pieces the task module's route files share (router layer).

The error response reference, the ``Cache-Control`` and ``Vary`` header descriptions and
their setter, the request's resolved language, the ``taskId`` path parameter and the
``task.detail.view`` grant of the task-scoped reads.
"""

import uuid
from typing import Annotated, Any

from fastapi import Depends, Path, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.i18n import MessageCatalog
from app.core.permissions import PermissionKey
from app.core.schemas import ErrorResponse

__all__ = [
    "ERROR",
    "NO_STORE",
    "NO_STORE_HEADER",
    "VARY_HEADER",
    "DetailGrant",
    "TaskId",
    "headers",
    "locale_of",
    "no_store",
]

ERROR: dict[str, object] = {"model": ErrorResponse}
"""The ``responses`` entry of every error status."""

REQUIRE_DETAIL = require_permission(PermissionKey.TASK_DETAIL_VIEW, task_id_param="taskId")
DetailGrant = Annotated[AccessGrant, Depends(REQUIRE_DETAIL)]
TaskId = Annotated[uuid.UUID, Path(alias="taskId", description="The task ID.")]

NO_STORE = "private, no-store"
NO_STORE_HEADER: dict[str, object] = {
    "description": "The caller's tasks and permissions must not be stored by HTTP caches.",
    "schema": {"type": "string"},
}
VARY_HEADER: dict[str, object] = {
    "description": "The response depends on the request's language.",
    "schema": {"type": "string"},
}


def locale_of(request: Request) -> str:
    """Return the request's resolved language, the one error messages use."""
    catalog: MessageCatalog = request.app.state.message_catalog
    return catalog.effective_locale(getattr(request.state, "locale", None))


def no_store(response: Response, *, by_language: bool) -> None:
    """Keep the response out of HTTP caches; ``by_language`` also sets ``Vary``."""
    response.headers["Cache-Control"] = NO_STORE
    if by_language:
        response.headers["Vary"] = "Accept-Language"


def headers(**described: dict[str, object]) -> dict[int | str, dict[str, Any]]:
    """Return the ``responses`` of a read: the ``200`` headers, ``401`` and ``403``."""
    return {200: {"headers": described}, 401: ERROR, 403: ERROR}
