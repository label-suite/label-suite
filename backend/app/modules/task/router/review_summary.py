"""What a reviewer reads of a whole task (spec 04-01 §審核員的任務摘要; review-task-summary).

``getReviewSummary``, ``listUnsubmittedItems`` and ``getNextReviewUnit`` go through ``ReviewGrant``,
which lets in the reviewers of a published task alone and comes before any parameter is validated.
No parameter says who the reviewer is. The annotators' card has a route of its own and none of
these numbers.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.envelope import ok
from app.core.schemas import ApiResponse
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    Limit,
    Offset,
    ReviewerRolePath,
    ReviewGrant,
    RunTypeQuery,
    TaskId,
    headers,
    no_store,
)
from app.modules.task.schemas.review_summary import (
    ReviewQuickEntryData,
    ReviewSummaryData,
    UnsubmittedItemPageData,
)
from app.modules.task.service import ReviewSummaryService, get_review_summary_service

__all__ = ["router"]

router = APIRouter()

Summaries = Annotated[ReviewSummaryService, Depends(get_review_summary_service)]

_TASK = "/tasks/{taskId}/acting-roles/{actingRole}"
_RESPONSES = {**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR, 422: ERROR}


@router.get(f"{_TASK}/review-summary", responses=_RESPONSES)
async def get_review_summary(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    grant: ReviewGrant,
    service: Summaries,
    run_type: RunTypeQuery,
) -> ApiResponse[ReviewSummaryData]:
    """Return how far the reviews of one annotation stage of the task are.

    The numbers are those of the whole stage and not of the caller, counted when they are asked
    for. They come with the cycle, the round and the run they belong to. A stage that has no run in
    the current cycle has none: every number is 0. A task that cannot be seen is reported as not
    found.
    """
    data = await service.summary(grant, run_type)
    no_store(response, by_language=False)
    return ok(data, request)


@router.get(f"{_TASK}/unsubmitted-items", responses=_RESPONSES)
async def list_unsubmitted_items(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    grant: ReviewGrant,
    service: Summaries,
    run_type: RunTypeQuery,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[UnsubmittedItemPageData]:
    """List the items of one annotation stage nobody has submitted yet, in the stage's list order.

    They have no review unit, so the caller's list does not have them. An item that was excluded as
    a whole is not among them. Nothing is said of who has yet to submit one.
    """
    page = await service.unsubmitted(grant, run_type, limit, offset)
    no_store(response, by_language=False)
    return ok(page, request)


@router.get(f"{_TASK}/next-review-unit", responses=_RESPONSES)
async def get_next_review_unit(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    grant: ReviewGrant,
    service: Summaries,
    run_type: RunTypeQuery,
) -> ApiResponse[ReviewQuickEntryData]:
    """Return the first review unit of one annotation stage the caller can review now.

    It is the first in the stage's list order, whatever the list is filtered by or searched for.
    Units of an item the caller still has to submit an annotation of himself are passed over, and
    only whether there are any is said. Having nothing to review is not an error: `next` is null.
    """
    data = await service.next_unit(grant, run_type)
    no_store(response, by_language=False)
    return ok(data, request)
