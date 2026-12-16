"""Routes of the task module (router layer; specs 03-01 and 03-02, api-contract.md).

Every route authorizes with one system-role cell of the caller, read on every request:

- The task-list routes (``listTasks``, ``getTaskListAccess``, ``getTaskOutputTypeCatalog``
  and ``deleteTask``) use ``task.list.view``.
- The New Task routes (``getTaskCreationOptions`` and ``createTask``) use ``task.create``;
  task roles and ``task.list.view`` play no part in them.

``getTask`` is the one task-scoped route: it uses the task-layer ``task.detail.view`` cell
of the caller's effective roles in the task named by the path (spec 03-03). A path that is
not a UUID, a task that does not exist or is archived, and a caller without an effective
role all get the same ``404``.

``createTask`` declares no form or file parameter, so FastAPI never reads its body: the
grant, then the optional ``X-Expected-Account-Id`` check (a dependency on the grant), then
the ``Idempotency-Key`` read in the handler, and only then the bounded multipart read
(design D1). A refused request therefore never has its body read.

The grant comes before any parameter is validated: FastAPI runs the dependencies first and
validates the route's own query and path parameters afterwards, and ``outputType`` is
checked against the catalog by a dependency declared after the grant (clarification P6).
Query parameters are declared one by one, so an undeclared one is ignored (A2). The router
only turns HTTP into service calls and wraps the result in the envelope. Handler docstrings
become the published operation descriptions, so they stay free of internal names.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Path, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from pydantic import WithJsonSchema

from app.core.authz import AccessGrant, require_permission
from app.core.clock import utc_now
from app.core.envelope import ok
from app.core.i18n import MessageCatalog
from app.core.paths import API_V1_PREFIX
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse, PaginatedResponse
from app.modules.task.creation_form import (
    TaskCreateRequestLimits,
    get_task_create_request_limits,
    task_create_form,
    task_create_multipart_schema,
)
from app.modules.task.errors import TaskCreateAccountMismatchError
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.schemas import (
    MAX_TASK_LIST_LIMIT,
    TaskCreatedData,
    TaskCreateFields,
    TaskCreationOptionsData,
    TaskDetailData,
    TaskListAccessData,
    TaskListItem,
    TaskListKeyword,
    TaskListQuery,
    TaskOutputTypeCatalogData,
    TaskThreadFields,
)
from app.modules.task.service import (
    TaskArchiveService,
    TaskCreateService,
    TaskCreationService,
    TaskDetailService,
    TaskListService,
    get_task_archive_service,
    get_task_create_service,
    get_task_creation_service,
    get_task_detail_service,
    get_task_list_service,
)
from app.modules.task.statuses import AnnotationStage, TaskStatus

__all__ = [
    "EXPECTED_ACCOUNT_HEADER",
    "IDEMPOTENCY_KEY_HEADER",
    "OPENAPI_COMPONENT_MODELS",
    "router",
]

router = APIRouter()

OPENAPI_COMPONENT_MODELS = (TaskCreateFields, TaskThreadFields)
"""Request models ``createTask`` reads from its multipart body itself; the assembly point
registers them as OpenAPI components so the frontend gets their types."""

_ERROR: dict[str, object] = {"model": ErrorResponse}
REQUIRE_VIEW = require_permission(PermissionKey.TASK_LIST_VIEW)
REQUIRE_CREATE = require_permission(PermissionKey.TASK_CREATE)
REQUIRE_DETAIL = require_permission(PermissionKey.TASK_DETAIL_VIEW, task_id_param="taskId")

ViewGrant = Annotated[AccessGrant, Depends(REQUIRE_VIEW)]
Listing = Annotated[TaskListService, Depends(get_task_list_service)]
Catalog = Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)]
Archiving = Annotated[TaskArchiveService, Depends(get_task_archive_service)]
CreateGrant = Annotated[AccessGrant, Depends(REQUIRE_CREATE)]
Creation = Annotated[TaskCreationService, Depends(get_task_creation_service)]
DetailGrant = Annotated[AccessGrant, Depends(REQUIRE_DETAIL)]
Detail = Annotated[TaskDetailService, Depends(get_task_detail_service)]
TaskId = Annotated[uuid.UUID, Path(alias="taskId", description="The task ID.")]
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

NO_STORE = "private, no-store"
_NO_STORE_HEADER: dict[str, object] = {
    "description": "The caller's tasks and permissions must not be stored by HTTP caches.",
    "schema": {"type": "string"},
}
_VARY_HEADER: dict[str, object] = {
    "description": "The response depends on the request's language.",
    "schema": {"type": "string"},
}


def _locale(request: Request) -> str:
    """Return the request's resolved language, the one error messages use."""
    catalog: MessageCatalog = request.app.state.message_catalog
    return catalog.effective_locale(getattr(request.state, "locale", None))


def _no_store(response: Response, *, by_language: bool) -> None:
    response.headers["Cache-Control"] = NO_STORE
    if by_language:
        response.headers["Vary"] = "Accept-Language"


async def _output_type(
    _grant: ViewGrant,
    catalog: Catalog,
    output_type: Annotated[
        str | None, Query(alias="outputType", description="Keep one output type.")
    ] = None,
) -> str | None:
    """Return ``outputType`` once the caller is authorized; an unknown key is ``422``."""
    if output_type is None or catalog.is_known(output_type):
        return output_type
    raise RequestValidationError(
        [
            {
                "type": "enum",
                "loc": ("query", "outputType"),
                "msg": "Input should be a key of the output-type catalog",
            }
        ]
    )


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


def _headers(**headers: dict[str, object]) -> dict[int | str, dict[str, Any]]:
    return {200: {"headers": headers}, 401: _ERROR, 403: _ERROR}


@router.get(
    "/tasks",
    responses={
        **_headers(**{"Cache-Control": _NO_STORE_HEADER, "Vary": _VARY_HEADER}),
        422: _ERROR,
    },
)
async def list_tasks(
    request: Request,
    response: Response,
    grant: ViewGrant,
    service: Listing,
    output_type: Annotated[str | None, Depends(_output_type)],
    keyword: Annotated[
        TaskListKeyword | None,
        Query(
            description=(
                "Part of the task name, or of a status, annotation stage or output type "
                "in the request's language or as its key."
            )
        ),
    ] = None,
    annotation_stage: Annotated[
        AnnotationStage | None,
        Query(alias="annotationStage", description="Keep one annotation stage."),
    ] = None,
    status: Annotated[TaskStatus | None, Query(description="Keep one status.")] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_TASK_LIST_LIMIT, description="Page size.")] = 20,
    offset: Annotated[int, Query(ge=0, description="Matches to skip.")] = 0,
) -> ApiResponse[PaginatedResponse[TaskListItem]]:
    """List the tasks the caller may see, most recently updated first.

    A platform member sees the tasks they take part in; a system administrator sees every
    task. Archived tasks are never listed. The keyword ignores case and is matched in the
    request's language; percent signs, underscores and backslashes are plain characters.
    """
    query = TaskListQuery(
        keyword=keyword or None,
        output_type=output_type,
        annotation_stage=annotation_stage,
        status=status,
        limit=limit,
        offset=offset,
    )
    page = await service.list_tasks(grant.principal, query, _locale(request))
    _no_store(response, by_language=True)
    return ok(page, request)


@router.get("/task-list-access", responses=_headers(**{"Cache-Control": _NO_STORE_HEADER}))
async def get_task_list_access(
    request: Request, response: Response, grant: ViewGrant, service: Listing
) -> ApiResponse[TaskListAccessData]:
    """Report whether the caller may create tasks, for showing New Task on the task list.

    Only the caller's own permission is returned, as a boolean; a permission that is
    switched off is reported as false and does not refuse the request.
    """
    data = await service.access(grant.principal.role)
    _no_store(response, by_language=False)
    return ok(data, request)


@router.get(
    "/task-output-type-catalog",
    responses=_headers(**{"Cache-Control": _NO_STORE_HEADER, "Vary": _VARY_HEADER}),
)
async def get_task_output_type_catalog(
    request: Request, response: Response, _grant: ViewGrant, service: Listing
) -> ApiResponse[TaskOutputTypeCatalogData]:
    """Return the platform's output types in order, named in the request's language.

    The list, its order and its names come from the platform's configuration.
    """
    data = service.output_type_catalog(_locale(request))
    _no_store(response, by_language=True)
    return ok(data, request)


@router.get(
    "/task-creation-options",
    responses=_headers(**{"Cache-Control": _NO_STORE_HEADER, "Vary": _VARY_HEADER}),
)
async def get_task_creation_options(
    request: Request, response: Response, _grant: CreateGrant, service: Creation
) -> ApiResponse[TaskCreationOptionsData]:
    """Return what the New Task page offers, named in the request's language.

    The categories with their output types, the input types, the rule for guessing input
    fields and the limits of the first step all come from the platform's configuration.
    Only callers who may create tasks receive them; the decision is made on every call.
    """
    data = service.options(_locale(request))
    _no_store(response, by_language=True)
    return ok(data, request)


@router.get(
    "/tasks/{taskId}",
    responses={**_headers(**{"Cache-Control": _NO_STORE_HEADER}), 404: _ERROR},
)
async def get_task(
    request: Request, response: Response, _task_id: TaskId, grant: DetailGrant, service: Detail
) -> ApiResponse[TaskDetailData]:
    """Return a task's name, status and annotation stage, and what the caller may do in it.

    Only callers who hold a role in the task get it, and only the caller's own roles and
    permissions are returned. A task that does not exist, is archived or that the caller
    holds no role in is reported as not found; the decision is made on every call.
    """
    data = await service.get(grant)
    _no_store(response, by_language=False)
    return ok(data, request)


@router.delete(
    "/tasks/{taskId}",
    status_code=204,
    response_class=Response,
    responses={code: _ERROR for code in (401, 403, 404, 409, 422)},
)
async def delete_task(task_id: TaskId, grant: ViewGrant, service: Archiving) -> Response:
    """Move a draft task to the archive.

    A system administrator may archive any draft task; a platform member only a draft task
    they lead. The task's data is kept and it leaves every task list. A task that is not
    a draft cannot be archived.
    """
    await service.archive(grant.principal, task_id, utc_now())
    return Response(status_code=204)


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
        **{code: _ERROR for code in (400, 401, 403, 409, 413, 422)},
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
