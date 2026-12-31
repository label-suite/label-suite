"""Ruling on a review unit in dispute (spec 04-02 §仲裁版面; annotation-arbitration).

``updateReviewArbitration`` goes through ``ReviewGrant`` like the rest of a reviewer's workspace;
who of the reviewers may rule on the unit is the service's business. The body is read within its
limit only after the grant.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response
from fastapi.exceptions import RequestValidationError

from app.core.envelope import ok
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.errors import AnnotationRequestTooLargeError
from app.modules.task.request_body import invalid_places
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    ReviewerRolePath,
    ReviewGrant,
    RunTypeQuery,
    TaskId,
    headers,
    json_body_schema,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import ANNOTATION_REQUEST_MAX_BYTES
from app.modules.task.schemas.arbitration import ReviewArbitrationRequest
from app.modules.task.schemas.review_submission import ReviewSubmissionData
from app.modules.task.service.arbitration import (
    ArbitrationService,
    get_arbitration_service,
)
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES
from app.modules.task.service.ruling_request import ArbitrationItemsError

__all__ = ["REQUEST_MODELS", "router", "unreadable_items"]

router = APIRouter()

REQUEST_MODELS: tuple[type[RequestModel], ...] = (ReviewArbitrationRequest,)
"""The request model the route reads itself; registered as an OpenAPI component."""

Arbitrations = Annotated[ArbitrationService, Depends(get_arbitration_service)]


def unreadable_items(error: ArbitrationItemsError) -> RequestValidationError:
    """Return the ``422`` for a ruling that does not have every item exactly once."""
    return invalid_places(
        [
            (
                ("items",) if place is None else ("items", place, "itemKey"),
                code,
                ANSWER_PROBLEM_MESSAGES[code],
            )
            for place, code in error.problems
        ]
    )


@router.put(
    "/tasks/{taskId}/acting-roles/{actingRole}/review-workspace-units/{unitId}/review-arbitration",
    openapi_extra=json_body_schema(ReviewArbitrationRequest),
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER}),
        **{code: ERROR for code in (400, 404, 409, 413, 422)},
    },
)
async def update_review_arbitration(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    unit_id: Annotated[str, Path(alias="unitId", description="The review unit's ID.")],
    grant: ReviewGrant,
    service: Arbitrations,
    run_type: RunTypeQuery,
) -> ApiResponse[ReviewSubmissionData]:
    """Rule on every item of a unit in dispute at once; a ruling cannot be changed.

    The unit is settled unless an item is left to the project leader. An item that was not decided
    and choices that do not fit together are all reported at once. The same ruling again changes
    nothing. Only an arbiter who neither annotated nor reviewed the unit is let in, and he has to
    have submitted his own annotation of the item. A ruling on a unit that somebody ruled on, and
    one on a review that has changed since, are refused. The result names the caller's next unit.
    A unit that is not in this stage and a task that cannot be seen are both reported as not found.
    """
    body = await read_json_body(
        request,
        ReviewArbitrationRequest,
        limit=ANNOTATION_REQUEST_MAX_BYTES,
        too_large=AnnotationRequestTooLargeError,
    )
    try:
        data = await service.submit(grant, run_type, unit_id, body)
    except ArbitrationItemsError as error:
        raise unreadable_items(error) from None
    no_store(response, by_language=False)
    return ok(data, request)
