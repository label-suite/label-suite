"""The exception pool of a project leader (spec 04-02 §最終例外池; final-exceptions).

The four routes go through ``ExceptionGrant``, which lets in the project leaders of a published task
alone and comes before any parameter is validated. The item is taken as text, so that a malformed ID
is the same not found as one that does not exist. The body of a resolution is read within its limit
only after the grant. Nothing of an answer is ever in an address.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response

from app.core.envelope import ok
from app.core.schemas import ApiResponse, PaginatedResponse, RequestModel
from app.modules.task.errors import AnnotationRequestTooLargeError
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    ExceptionGrant,
    LeaderRolePath,
    Limit,
    Offset,
    RunTypeQuery,
    TaskId,
    headers,
    json_body_schema,
    locale_of,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import ANNOTATION_REQUEST_MAX_BYTES
from app.modules.task.schemas.exceptions import (
    ExceptionItemContentData,
    ExceptionItemData,
    ExceptionResolutionData,
    ExceptionResolutionRequest,
    ExceptionWorkspaceData,
)
from app.modules.task.service.exception_items import (
    ExceptionItemService,
    get_exception_item_service,
)
from app.modules.task.service.exception_resolution import (
    ExceptionResolutionService,
    get_exception_resolution_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUEST_MODELS: tuple[type[RequestModel], ...] = (ExceptionResolutionRequest,)
"""The request model the route reads itself; registered as an OpenAPI component."""

Items = Annotated[ExceptionItemService, Depends(get_exception_item_service)]
Resolutions = Annotated[ExceptionResolutionService, Depends(get_exception_resolution_service)]
ExceptionId = Annotated[
    str, Path(alias="exceptionId", description="The ID of an item that is left to resolve.")
]

_TASK = "/tasks/{taskId}/acting-roles/{actingRole}"
_BY_LANGUAGE = headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER})
_PRIVATE = headers(**{"Cache-Control": NO_STORE_HEADER})


def _refusals(*codes: int) -> dict[int | str, dict[str, object]]:
    return {code: ERROR for code in codes}


@router.get(f"{_TASK}/exception-workspace", responses={**_BY_LANGUAGE, **_refusals(404, 422)})
async def get_exception_workspace(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    grant: ExceptionGrant,
    service: Items,
    run_type: RunTypeQuery,
) -> ApiResponse[ExceptionWorkspaceData]:
    """Return the frame of the exceptions of a stage: the settings, the instructions, how many.

    The first item to open is the first of the list the caller can open; there is none when
    nothing is left or everything waits for the caller's own annotation. The names of the output
    types follow the request's language. A stage without a run and a task that cannot be seen are
    both reported as not found.
    """
    data = await service.frame(grant, run_type, locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)


@router.get(f"{_TASK}/exception-items", responses={**_BY_LANGUAGE, **_refusals(404, 422)})
async def list_exception_items(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    grant: ExceptionGrant,
    service: Items,
    run_type: RunTypeQuery,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[PaginatedResponse[ExceptionItemData]]:
    """List what an arbiter took neither side of and nobody has resolved, a row for each item.

    The rows of an item of the dataset stand together. A row says which item of the annotation it
    is and not whose side has it. While the caller still has to annotate the item of the dataset,
    its rows are listed as blocked and do not say that either. Counts in a summary follow the
    request's language. A stage without a run and a task that cannot be seen are both reported as
    not found.
    """
    page = await service.page(grant, run_type, limit, offset, locale_of(request))
    no_store(response, by_language=True)
    return ok(page, request)


@router.get(
    f"{_TASK}/exception-items/{{exceptionId}}", responses={**_PRIVATE, **_refusals(404, 409, 422)}
)
async def get_exception_item(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    exception_id: ExceptionId,
    grant: ExceptionGrant,
    service: Items,
    run_type: RunTypeQuery,
) -> ApiResponse[ExceptionItemContentData]:
    """Return one item that is left to resolve, with both sides, the reasons and the names.

    Every item of the same review unit comes with it, as does what an answer of the caller's own
    can connect. An item the caller still has to annotate is refused before anything else is told.
    One that was resolved is refused as well. One that is not in this stage or was never left to
    resolve and a task that cannot be seen are all reported as not found.
    """
    data = await service.item(grant, run_type, exception_id)
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    f"{_TASK}/exception-items/{{exceptionId}}/exception-resolution",
    openapi_extra=json_body_schema(ExceptionResolutionRequest),
    responses={**_PRIVATE, **_refusals(400, 404, 409, 413, 422)},
)
async def update_exception_resolution(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    exception_id: ExceptionId,
    grant: ExceptionGrant,
    service: Resolutions,
    run_type: RunTypeQuery,
) -> ApiResponse[ExceptionResolutionData]:
    """Resolve one item: take a side, write an answer of the caller's own, or leave it out.

    It cannot be undone. An answer of the caller's own takes the place of the whole output type of
    the review unit, with everything that was decided on it before; it is only taken in the official
    run and while no item of that output type was left out. The same request again changes nothing
    and is answered alike. When the item was resolved in the meantime nothing is stored, nor when
    the relations that would leave with an entity, or the entities to choose from, have changed
    since the item was read. The result names the next item the caller can open.
    """
    body = await read_json_body(
        request,
        ExceptionResolutionRequest,
        limit=ANNOTATION_REQUEST_MAX_BYTES,
        too_large=AnnotationRequestTooLargeError,
    )
    data = await service.resolve(grant, run_type, exception_id, body)
    no_store(response, by_language=False)
    return ok(data, request)
