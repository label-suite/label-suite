"""Task-list routes (spec 03-01): the list, its access, its catalog and archiving.

They are ``listTasks``, ``getTaskListAccess``, ``getTaskOutputTypeCatalog`` and
``deleteTask``.
Every route authorizes with the caller's system-role ``task.list.view`` cell, read on every
request. The grant comes before any parameter is validated: FastAPI runs the dependencies
first and validates the route's own query and path parameters afterwards, and
``outputType`` is checked against the catalog by a dependency declared after the grant
(clarification P6). Query parameters are declared one by one, so an undeclared one is
ignored (A2).
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.exceptions import RequestValidationError

from app.core.authz import AccessGrant, require_permission
from app.core.clock import utc_now
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, PaginatedResponse
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    TaskId,
    headers,
    locale_of,
    no_store,
)
from app.modules.task.schemas import (
    MAX_TASK_LIST_LIMIT,
    TaskListAccessData,
    TaskListItem,
    TaskListKeyword,
    TaskListQuery,
    TaskListSort,
    TaskOutputTypeCatalogData,
)
from app.modules.task.schemas.listing import DEFAULT_TASK_LIST_SORT
from app.modules.task.service import (
    TaskArchiveService,
    TaskListService,
    get_task_archive_service,
    get_task_list_service,
)
from app.modules.task.statuses import AnnotationStage, TaskStatus

__all__ = ["router"]

router = APIRouter()

REQUIRE_VIEW = require_permission(PermissionKey.TASK_LIST_VIEW)
ViewGrant = Annotated[AccessGrant, Depends(REQUIRE_VIEW)]
Listing = Annotated[TaskListService, Depends(get_task_list_service)]
Catalog = Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)]
Archiving = Annotated[TaskArchiveService, Depends(get_task_archive_service)]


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


@router.get(
    "/tasks",
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}),
        422: ERROR,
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
    sort: Annotated[
        TaskListSort, Query(description="The column to order by and its direction.")
    ] = DEFAULT_TASK_LIST_SORT,
    limit: Annotated[int, Query(ge=1, le=MAX_TASK_LIST_LIMIT, description="Page size.")] = 20,
    offset: Annotated[int, Query(ge=0, description="Matches to skip.")] = 0,
) -> ApiResponse[PaginatedResponse[TaskListItem]]:
    """List the tasks the caller may see, by default most recently updated first.

    A platform member sees the tasks they take part in; a system administrator sees every
    task. Archived tasks are never listed. The keyword ignores case and is matched in the
    request's language; percent signs, underscores and backslashes are plain characters.
    Names are ordered the same way in every language: digits, English, then Chinese by strokes.
    """
    query = TaskListQuery(
        keyword=keyword or None,
        output_type=output_type,
        annotation_stage=annotation_stage,
        status=status,
        limit=limit,
        offset=offset,
        sort=sort,
    )
    page = await service.list_tasks(grant.principal, query, locale_of(request))
    no_store(response, by_language=True)
    return ok(page, request)


@router.get("/task-list-access", responses=headers(**{"Cache-Control": NO_STORE_HEADER}))
async def get_task_list_access(
    request: Request, response: Response, grant: ViewGrant, service: Listing
) -> ApiResponse[TaskListAccessData]:
    """Report whether the caller may create tasks, for showing New Task on the task list.

    Only the caller's own permission is returned, as a boolean; a permission that is
    switched off is reported as false and does not refuse the request.
    """
    data = await service.access(grant.principal.role)
    no_store(response, by_language=False)
    return ok(data, request)


@router.get(
    "/task-output-type-catalog",
    responses=headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}),
)
async def get_task_output_type_catalog(
    request: Request, response: Response, _grant: ViewGrant, service: Listing
) -> ApiResponse[TaskOutputTypeCatalogData]:
    """Return the platform's output types in order, named in the request's language.

    The list, its order and its names come from the platform's configuration.
    """
    data = service.output_type_catalog(locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)


@router.delete(
    "/tasks/{taskId}",
    status_code=204,
    response_class=Response,
    responses={code: ERROR for code in (401, 403, 404, 409, 422)},
)
async def delete_task(task_id: TaskId, grant: ViewGrant, service: Archiving) -> Response:
    """Move a draft task to the archive.

    A system administrator may archive any draft task; a platform member only a draft task
    they lead. The task's data is kept and it leaves every task list. A task that is not
    a draft cannot be archived.
    """
    await service.archive(grant.principal, task_id, utc_now())
    return Response(status_code=204)
