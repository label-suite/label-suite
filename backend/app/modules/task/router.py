"""Routes of the task module (router layer; specs 03-01 and 03-02, api-contract.md).

Every route authorizes with one system-role cell of the caller, read on every request:

- The task-list routes (``listTasks``, ``getTaskListAccess``, ``getTaskOutputTypeCatalog``
  and ``deleteTask``) use ``task.list.view``.
- The New Task route (``getTaskCreationOptions``) uses ``task.create``; task roles and
  ``task.list.view`` play no part in it.

The grant comes before any parameter is validated: FastAPI runs the dependencies first and
validates the route's own query and path parameters afterwards, and ``outputType`` is
checked against the catalog by a dependency declared after the grant (clarification P6).
Query parameters are declared one by one, so an undeclared one is ignored (A2). The router
only turns HTTP into service calls and wraps the result in the envelope. Handler docstrings
become the published operation descriptions, so they stay free of internal names.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from fastapi.exceptions import RequestValidationError

from app.core.authz import AccessGrant, require_permission
from app.core.clock import utc_now
from app.core.envelope import ok
from app.core.i18n import MessageCatalog
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse, PaginatedResponse
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.schemas import (
    MAX_TASK_LIST_LIMIT,
    TaskCreationOptionsData,
    TaskListAccessData,
    TaskListItem,
    TaskListKeyword,
    TaskListQuery,
    TaskOutputTypeCatalogData,
)
from app.modules.task.service import (
    TaskArchiveService,
    TaskCreationService,
    TaskListService,
    get_task_archive_service,
    get_task_creation_service,
    get_task_list_service,
)
from app.modules.task.statuses import AnnotationStage, TaskStatus

__all__ = ["router"]

router = APIRouter()

_ERROR: dict[str, object] = {"model": ErrorResponse}
REQUIRE_VIEW = require_permission(PermissionKey.TASK_LIST_VIEW)
REQUIRE_CREATE = require_permission(PermissionKey.TASK_CREATE)

ViewGrant = Annotated[AccessGrant, Depends(REQUIRE_VIEW)]
Listing = Annotated[TaskListService, Depends(get_task_list_service)]
Catalog = Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)]
Archiving = Annotated[TaskArchiveService, Depends(get_task_archive_service)]
CreateGrant = Annotated[AccessGrant, Depends(REQUIRE_CREATE)]
Creation = Annotated[TaskCreationService, Depends(get_task_creation_service)]
TaskId = Annotated[uuid.UUID, Path(alias="taskId", description="The task ID.")]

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
