"""The annotation list's routes (spec 04-01).

They are ``listAnnotationTasks``, ``getAnnotationTask`` and ``listAnnotationItems``. The first
one only needs a signed-in caller and lists what is theirs. The other two name the role they are
asked as in the path and go through ``ActingGrant``. That grant comes before any parameter is
validated, so a caller who cannot see the task learns nothing from the shape of the request.
There is no parameter for whose items are read: they are always the caller's.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response

from app.core.auth import Principal, get_current_principal
from app.core.envelope import ok
from app.core.schemas import ApiResponse, PaginatedResponse
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    ActingGrant,
    TaskId,
    headers,
    locale_of,
    no_store,
)
from app.modules.task.schemas import (
    MAX_ANNOTATION_PAGE,
    ActingRole,
    AnnotationItemData,
    AnnotationItemStatus,
    AnnotationTaskData,
    AnnotationTaskOptionData,
)
from app.modules.task.service import (
    AnnotationItemService,
    AnnotationTaskService,
    get_annotation_item_service,
    get_annotation_task_service,
)
from app.modules.task.work_states import RunType

__all__ = ["router"]

router = APIRouter()

Caller = Annotated[Principal, Depends(get_current_principal)]
Tasks = Annotated[AnnotationTaskService, Depends(get_annotation_task_service)]
Items = Annotated[AnnotationItemService, Depends(get_annotation_item_service)]
ActingRolePath = Annotated[
    ActingRole, Path(alias="actingRole", description="The caller's task role to act in.")
]
RunTypeQuery = Annotated[RunType, Query(alias="runType", description="The annotation stage.")]
Limit = Annotated[int, Query(ge=1, le=MAX_ANNOTATION_PAGE, description="Page size.")]
Offset = Annotated[int, Query(ge=0, description="Rows to skip.")]

_BY_LANGUAGE = {"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}


@router.get(
    "/annotation-tasks",
    responses={200: {"headers": _BY_LANGUAGE}, 401: ERROR, 422: ERROR},
)
async def list_annotation_tasks(
    request: Request,
    response: Response,
    principal: Caller,
    service: Tasks,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[PaginatedResponse[AnnotationTaskOptionData]]:
    """List the tasks the caller can annotate or review, most recently updated first.

    A task the caller holds both roles in is listed once for each, as an annotator first. Only
    tasks that have been published and are not archived are listed, and only for a role the
    platform lets work. An annotator gets their own progress in the stage the task is in. The
    names of the output types follow the request's language.
    """
    page = await service.list(principal, limit, offset, locale_of(request))
    no_store(response, by_language=True)
    return ok(page, request)


@router.get(
    "/tasks/{taskId}/acting-roles/{actingRole}/annotation-task",
    responses={**headers(**_BY_LANGUAGE), 404: ERROR, 422: ERROR},
)
async def get_annotation_task(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    grant: ActingGrant,
    service: Tasks,
    run_type: RunTypeQuery,
) -> ApiResponse[AnnotationTaskData]:
    """Return a task as one of the caller's roles sees it in one annotation stage.

    An annotator gets the number of their own items, their progress and the item to go on with.
    For a reviewer these are null. A task that does not exist, is archived, was never published
    or that the caller does not hold the role in is reported as not found.
    """
    data = await service.get(grant, run_type, locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)


@router.get(
    "/tasks/{taskId}/acting-roles/{actingRole}/annotation-items",
    responses={**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR, 422: ERROR},
)
async def list_annotation_items(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    grant: ActingGrant,
    service: Items,
    run_type: RunTypeQuery,
    status: Annotated[
        AnnotationItemStatus | None, Query(description="Keep one completion status.")
    ] = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[PaginatedResponse[AnnotationItemData]]:
    """List the caller's own items of one annotation stage, in the stage's list order.

    The dry run is the latest round of the current cycle. The total counts the caller's items
    that match. The page is empty for a reviewer and for a stage that has not started. A task
    that cannot be seen is reported as not found.
    """
    page = await service.list(grant, run_type, status, limit, offset)
    no_store(response, by_language=False)
    return ok(page, request)
