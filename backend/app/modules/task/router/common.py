"""Pieces the task module's route files share (router layer).

The error response reference, the ``Cache-Control`` and ``Vary`` header descriptions and
their setter, the request's resolved language, the ``taskId`` path parameter, the
``task.detail.view`` grant of the task-scoped reads, the grants of what somebody does as an
annotator or as a reviewer, the query parameters of the annotation pages, and the bounded JSON
body reader of the writes with its ``openapi_extra`` request body, and the ``Idempotency-Key``
reader of the two creations that can be sent again.
"""

import asyncio
import uuid
from typing import Annotated, Any, Literal

from fastapi import Depends, Path, Query, Request, Response
from fastapi.exceptions import RequestValidationError

from app.core.authz import AccessGrant, require_permission
from app.core.authz_acting import require_acting_permission
from app.core.errors import AppError
from app.core.i18n import MessageCatalog
from app.core.permissions import PermissionKey
from app.core.schemas import ErrorResponse, RequestModel
from app.modules.task.errors import TaskSettingsRequestTooLargeError
from app.modules.task.multipart_form import bounded_chunks, declared_size
from app.modules.task.request_body import validated_body
from app.modules.task.schemas import MAX_ANNOTATION_PAGE, TASK_SETTINGS_REQUEST_MAX_BYTES
from app.modules.task.search_rules import (
    TIME_ZONE_MAX_LENGTH,
    Search,
    known_zone,
    needle_of,
)
from app.modules.task.service import TASK_PUBLISHED
from app.modules.task.work_states import RunType

__all__ = [
    "ACTING_GRANT",
    "ERROR",
    "EXCEPTION_GRANT",
    "GUIDELINE_GRANT",
    "IDEMPOTENCY_KEY_HEADER",
    "NO_STORE",
    "NO_STORE_HEADER",
    "REVIEW_GRANT",
    "VARY_HEADER",
    "WORKSPACE_GRANT",
    "ActingGrant",
    "DetailGrant",
    "ExceptionGrant",
    "GuidelineGrant",
    "GuidelineRolePath",
    "LeaderRolePath",
    "Limit",
    "Offset",
    "ReviewGrant",
    "ReviewerRolePath",
    "RunTypeQuery",
    "TaskId",
    "TimeZoneQuery",
    "WorkspaceGrant",
    "headers",
    "idempotency_key",
    "json_body_schema",
    "locale_of",
    "no_store",
    "read_json_body",
    "search_of",
]

ERROR: dict[str, object] = {"model": ErrorResponse}
"""The ``responses`` entry of every error status."""

REQUIRE_DETAIL = require_permission(PermissionKey.TASK_DETAIL_VIEW, task_id_param="taskId")
DetailGrant = Annotated[AccessGrant, Depends(REQUIRE_DETAIL)]
ACTING_GRANT = require_acting_permission(
    {
        "annotator": PermissionKey.ANNOTATION_ANNOTATE,
        "reviewer": PermissionKey.ANNOTATION_REVIEW,
    },
    task_id_param="taskId",
    acting_role_param="actingRole",
    visible=TASK_PUBLISHED,
)
"""What an annotator or a reviewer does in a task: only the role in the path counts, with its own
cell, and a task that was never published is not found. A project leader has no key here."""
ActingGrant = Annotated[AccessGrant, Depends(ACTING_GRANT)]
WORKSPACE_GRANT = require_acting_permission(
    {"annotator": PermissionKey.ANNOTATION_ANNOTATE},
    task_id_param="taskId",
    acting_role_param="actingRole",
    visible=TASK_PUBLISHED,
)
"""What an annotator does with the items of a task. Every other acting role is not found."""
WorkspaceGrant = Annotated[AccessGrant, Depends(WORKSPACE_GRANT)]
REVIEW_GRANT = require_acting_permission(
    {"reviewer": PermissionKey.ANNOTATION_REVIEW},
    task_id_param="taskId",
    acting_role_param="actingRole",
    visible=TASK_PUBLISHED,
)
"""What a reviewer does with the review units of a task. Every other acting role is not found."""
ReviewerRolePath = Annotated[
    Literal["reviewer"], Path(alias="actingRole", description="The caller's task role to act in.")
]
"""The role in the path of whatever only a reviewer of the task asks for."""

ReviewGrant = Annotated[AccessGrant, Depends(REVIEW_GRANT)]
EXCEPTION_GRANT = require_acting_permission(
    {"project_leader": PermissionKey.TASK_DETAIL_VIEW},
    task_id_param="taskId",
    acting_role_param="actingRole",
    visible=TASK_PUBLISHED,
)
"""What a project leader does with the exceptions of a task. Every other acting role is not found,
and what else he is in the task neither opens nor closes anything."""
ExceptionGrant = Annotated[AccessGrant, Depends(EXCEPTION_GRANT)]
GUIDELINE_GRANT = require_acting_permission(
    {
        "reviewer": PermissionKey.ANNOTATION_REVIEW,
        "project_leader": PermissionKey.TASK_DETAIL_VIEW,
    },
    task_id_param="taskId",
    acting_role_param="actingRole",
    visible=TASK_PUBLISHED,
)
"""Who reads the instructions of both groups: a reviewer, and a project leader beside an exception.
An annotator is not found, because the reviewers' instructions are none of his."""
GuidelineGrant = Annotated[AccessGrant, Depends(GUIDELINE_GRANT)]
GuidelineRolePath = Annotated[
    Literal["reviewer", "project_leader"],
    Path(alias="actingRole", description="The caller's task role to act in."),
]
"""The role in the path of a file of the instructions of both groups."""
LeaderRolePath = Annotated[
    Literal["project_leader"],
    Path(alias="actingRole", description="The caller's task role to act in."),
]
"""The role in the path of whatever only a project leader of the task asks for."""
RunTypeQuery = Annotated[RunType, Query(alias="runType", description="The annotation stage.")]
Limit = Annotated[int, Query(ge=1, le=MAX_ANNOTATION_PAGE, description="Page size.")]
Offset = Annotated[int, Query(ge=0, description="Rows to skip.")]
TaskId = Annotated[uuid.UUID, Path(alias="taskId", description="The task ID.")]
TimeZoneQuery = Annotated[
    str | None,
    Query(
        alias="timeZone",
        json_schema_extra={"maxLength": TIME_ZONE_MAX_LENGTH},
        description="The IANA name of the device's time zone, old names too. Required with "
        "`search` and ignored without it.",
    ),
]

IDEMPOTENCY_KEY_HEADER = "Idempotency-Key"
"""The request header naming one creation, the same for every send of it."""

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


def json_body_schema(model: type[RequestModel]) -> dict[str, object]:
    """``openapi_extra`` naming ``model``'s component as the required JSON body."""
    schema = {"$ref": f"#/components/schemas/{model.__name__}"}
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema}}}}


def idempotency_key(request: Request) -> uuid.UUID:
    """Return the ``Idempotency-Key`` header as a UUID; missing or malformed is ``422``."""
    value = request.headers.get(IDEMPOTENCY_KEY_HEADER)
    if value is not None:
        try:
            return uuid.UUID(value)
        except ValueError:
            pass
    raise RequestValidationError(
        [
            {
                "type": "missing" if value is None else "uuid_parsing",
                "loc": ("header", IDEMPOTENCY_KEY_HEADER),
                "msg": "Field required" if value is None else "Input should be a valid UUID",
            }
        ]
    )


async def read_json_body[M: RequestModel](
    request: Request,
    model: type[M],
    *,
    limit: int = TASK_SETTINGS_REQUEST_MAX_BYTES,
    too_large: type[AppError] = TaskSettingsRequestTooLargeError,
) -> M:
    """Read at most ``limit`` bytes and validate them as ``model``.

    Call it only after the route's grant has passed, so a caller without the cell never
    learns anything from the body's checks. A large body takes a while to validate, so that
    is not done on the event loop.

    Args:
        request: The request; its body has not been read yet.
        model: The route's request model.
        limit: The most bytes; the default is that of the task settings.
        too_large: What to raise beyond ``limit``.

    Raises:
        AppError: ``too_large``, when the declared or read body is over the limit.
        fastapi.exceptions.RequestValidationError: The body is not JSON or does not
            match ``model``; the problems name paths and codes, never the values sent.
    """
    declared_size(request, limit, too_large=too_large)
    body = bytearray()
    async for chunk in bounded_chunks(request, limit, too_large=too_large):
        body.extend(chunk)
    return await asyncio.to_thread(validated_body, model, bytes(body))


def search_of(typed: str | None, time_zone: str | None) -> Search | None:
    """Return the search of a request, or ``None`` without one.

    Every list that can be searched takes the same words and the same time zones.

    Raises:
        RequestValidationError: There is one and the time zone is missing, too long or not known.
    """
    needle = needle_of(typed)
    if needle is None:
        return None
    if time_zone is None:
        raise _time_zone_error("missing", "Field required")
    if len(time_zone) > TIME_ZONE_MAX_LENGTH:
        raise _time_zone_error("string_too_long", "Input should have at most 64 characters")
    zone = known_zone(time_zone)
    if zone is None:
        raise _time_zone_error("value_error", "Input should be a known time zone")
    return Search(needle, zone)


def _time_zone_error(kind: str, message: str) -> RequestValidationError:
    return RequestValidationError([{"type": kind, "loc": ("query", "timeZone"), "msg": message}])
