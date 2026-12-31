"""What waits for the project leader in the task's detail (spec 03-03 §負責人裁定, §最終例外池).

The four routes go through ``ExceptionGrant``, which lets in the project leaders of a published task
alone and comes before any parameter is validated. A unit is taken as text, so that a malformed ID
is the same not found as one that does not exist. The body of a ruling is that of an arbiter's and
is read within the same limit, only after the grant. Nothing of an answer is ever in an address.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response

from app.core.envelope import ok
from app.core.schemas import ApiResponse, PaginatedResponse
from app.modules.task.errors import AnnotationRequestTooLargeError
from app.modules.task.router.arbitration import unreadable_items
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
from app.modules.task.schemas.arbitration import ReviewArbitrationRequest
from app.modules.task.schemas.leader_rulings import (
    FinalExceptionData,
    LeaderRulingData,
    LeaderRulingPageData,
    LeaderRulingUnitData,
)
from app.modules.task.service.final_exceptions import (
    FinalExceptionService,
    get_final_exception_service,
)
from app.modules.task.service.leader_rulings import (
    LeaderRulingService,
    get_leader_ruling_service,
)
from app.modules.task.service.ruling_request import ArbitrationItemsError

__all__ = ["router"]

router = APIRouter()

Rulings = Annotated[LeaderRulingService, Depends(get_leader_ruling_service)]
Exceptions = Annotated[FinalExceptionService, Depends(get_final_exception_service)]
UnitId = Annotated[str, Path(alias="unitId", description="The review unit's ID.")]

_TASK = "/tasks/{taskId}/acting-roles/{actingRole}"
_BY_LANGUAGE = headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER})
_PRIVATE = headers(**{"Cache-Control": NO_STORE_HEADER})


def _refusals(*codes: int) -> dict[int | str, dict[str, object]]:
    return {code: ERROR for code in codes}


@router.get(f"{_TASK}/leader-rulings", responses={**_BY_LANGUAGE, **_refusals(404, 422)})
async def list_leader_rulings(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    grant: ExceptionGrant,
    service: Rulings,
    run_type: RunTypeQuery,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[LeaderRulingPageData]:
    """List the units in dispute that nobody can arbitrate, a row for each unit.

    A row has no answer and no reason. Units an arbiter can rule on are not listed and not counted
    either. While the caller still has to annotate the item himself, its units are listed as
    blocked. The names of the output types follow the request's language. A stage without a run
    and a task that cannot be seen are both reported as not found.
    """
    page = await service.page(grant, run_type, limit, offset, locale_of(request))
    no_store(response, by_language=True)
    return ok(page, request)


@router.get(f"{_TASK}/leader-rulings/{{unitId}}", responses={**_PRIVATE, **_refusals(404, 422)})
async def get_leader_ruling(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    unit_id: UnitId,
    grant: ExceptionGrant,
    service: Rulings,
    run_type: RunTypeQuery,
) -> ApiResponse[LeaderRulingUnitData]:
    """Return one unit the caller can rule on, with the question and both sides.

    While he still has to annotate the item himself, there are only the question and how many items
    of each output type are in dispute. A unit an arbiter can rule on, one that was ruled on, one
    that is not in this stage and a task that cannot be seen are all reported as not found.
    """
    data = await service.unit(grant, run_type, unit_id)
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    f"{_TASK}/leader-rulings/{{unitId}}/leader-ruling",
    openapi_extra=json_body_schema(ReviewArbitrationRequest),
    responses={**_PRIVATE, **_refusals(400, 404, 409, 413, 422)},
)
async def update_leader_ruling(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    unit_id: UnitId,
    grant: ExceptionGrant,
    service: Rulings,
    run_type: RunTypeQuery,
) -> ApiResponse[LeaderRulingData]:
    """Rule on every item of a unit in dispute at once, as an arbiter would; it cannot be changed.

    The unit is settled unless an item is left to the exception pool. The same ruling again changes
    nothing and is answered alike, whatever has become of the unit since. A ruling on a unit that
    somebody ruled on, one on a review that has changed since, and one on a unit an arbiter can rule
    on by now are refused. An item that was not decided and choices that do not fit together are all
    reported at once. A unit that is not in this stage and a task that cannot be seen are both
    reported as not found.
    """
    body = await read_json_body(
        request,
        ReviewArbitrationRequest,
        limit=ANNOTATION_REQUEST_MAX_BYTES,
        too_large=AnnotationRequestTooLargeError,
    )
    try:
        data = await service.rule(grant, run_type, unit_id, body)
    except ArbitrationItemsError as error:
        raise unreadable_items(error) from None
    no_store(response, by_language=False)
    return ok(data, request)


@router.get(f"{_TASK}/final-exceptions", responses={**_PRIVATE, **_refusals(404, 422)})
async def list_final_exceptions(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: LeaderRolePath,
    grant: ExceptionGrant,
    service: Exceptions,
    run_type: RunTypeQuery,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[PaginatedResponse[FinalExceptionData]]:
    """List what is left to be resolved, with who annotated, reviewed and ruled, and why.

    The items are those of the workspace, in the same order. A row has no answer, and no reason
    while the caller still has to annotate the item of the dataset himself. A stage without a run
    and a task that cannot be seen are both reported as not found.
    """
    page = await service.page(grant, run_type, limit, offset)
    no_store(response, by_language=False)
    return ok(page, request)
