"""New Task routes (spec 03-02): ``getTaskCreationOptions`` and ``createTask``.

Both use the caller's system-role ``task.create`` cell, read on every request; task roles
and ``task.list.view`` play no part in them.

``createTask`` declares no form or file parameter, so FastAPI never reads its body: the
grant, then the optional ``X-Expected-Account-Id`` check (a dependency on the grant), then
the ``Idempotency-Key`` read in the handler, and only then the bounded multipart read
(design D1). A refused request therefore never has its body read.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request, Response
from fastapi.exceptions import RequestValidationError
from pydantic import WithJsonSchema

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.paths import API_V1_PREFIX
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse
from app.modules.task.creation_form import (
    TaskCreateRequestLimits,
    get_task_create_request_limits,
    task_create_form,
    task_create_multipart_schema,
)
from app.modules.task.errors import TaskCreateAccountMismatchError
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    headers,
    locale_of,
    no_store,
)
from app.modules.task.schemas import TaskCreatedData, TaskCreationOptionsData
from app.modules.task.service import (
    TaskCreateService,
    TaskCreationService,
    get_task_create_service,
    get_task_creation_service,
)

__all__ = [
    "EXPECTED_ACCOUNT_HEADER",
    "IDEMPOTENCY_KEY_HEADER",
    "Creation",
    "require_expected_account",
    "router",
]

router = APIRouter()

REQUIRE_CREATE = require_permission(PermissionKey.TASK_CREATE)
CreateGrant = Annotated[AccessGrant, Depends(REQUIRE_CREATE)]
Creation = Annotated[TaskCreationService, Depends(get_task_creation_service)]
Creating = Annotated[TaskCreateService, Depends(get_task_create_service)]
RequestLimits = Annotated[TaskCreateRequestLimits, Depends(get_task_create_request_limits)]

EXPECTED_ACCOUNT_HEADER = "X-Expected-Account-Id"
IDEMPOTENCY_KEY_HEADER = "Idempotency-Key"
ExpectedAccountId = Annotated[
    uuid.UUID | None,
    WithJsonSchema({"type": "string", "format": "uuid"}),
    Header(
        alias=EXPECTED_ACCOUNT_HEADER,
        description="Account that opened the New Task page.",
    ),
]


@router.get(
    "/task-creation-options",
    responses=headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}),
)
async def get_task_creation_options(
    request: Request, response: Response, _grant: CreateGrant, service: Creation
) -> ApiResponse[TaskCreationOptionsData]:
    """Return what the New Task page offers, named in the request's language.

    The categories with their output types, the input types, the rule for guessing input
    fields and the limits of the first step all come from the platform's configuration.
    Only callers who may create tasks receive them; the decision is made on every call.
    """
    data = service.options(locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)


async def require_expected_account(
    grant: CreateGrant, expected_account_id: ExpectedAccountId = None
) -> AccessGrant:
    """Return the ``task.create`` grant once the optional expected account matches it.

    It takes the grant, so it always runs after authorization; a header that is not a
    UUID is ``422`` from its own validation.

    Raises:
        TaskCreateAccountMismatchError: The header names another account than the
            signed-in one (another tab switched accounts, clarification Q6).
    """
    if expected_account_id is not None and expected_account_id != grant.principal.user_id:
        raise TaskCreateAccountMismatchError
    return grant


CreatingGrant = Annotated[AccessGrant, Depends(require_expected_account)]


def _idempotency_key(request: Request) -> uuid.UUID:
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


_CREATED: dict[str, object] = {
    "description": "The task was created as a draft led by the caller.",
    "headers": {
        "Location": {
            "description": "Where the created task will be read.",
            "schema": {"type": "string"},
        }
    },
}
_REPLAYED: dict[str, object] = {
    "model": ApiResponse[TaskCreatedData],
    "description": "A repeat of an earlier creation; nothing new was written.",
}


@router.post(
    "/tasks",
    status_code=201,
    openapi_extra=task_create_multipart_schema(),
    responses={
        201: _CREATED,
        200: _REPLAYED,
        **{code: ERROR for code in (400, 401, 403, 409, 413, 422)},
    },
)
async def create_task(
    request: Request,
    response: Response,
    grant: CreatingGrant,
    service: Creating,
    limits: RequestLimits,
) -> ApiResponse[TaskCreatedData]:
    """Create a draft task from the four New Task steps, with its guideline attachments.

    The caller becomes the task's project leader. Sending the same creation again within
    24 hours returns the task it created without writing anything; sending other content
    under the same key is a conflict. The task's configuration, guideline and settings
    are checked again here, the same way the page checks them.
    """
    key = _idempotency_key(request)
    async with task_create_form(request, limits=limits) as form:
        outcome = await service.create(grant.principal, key, form.fields, form.attachments)
    if outcome.replayed:
        response.status_code = 200
    else:
        response.headers["Location"] = f"{API_V1_PREFIX}/tasks/{outcome.task_id}"
    return ok(TaskCreatedData(task_id=outcome.task_id), request)
