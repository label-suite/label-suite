"""A reviewer's annotation list (spec 04-01 §審核員視圖的清單; reviewer-list-rows).

``listReviewUnits`` and ``getReviewItem`` go through ``ReviewGrant``, which lets in the reviewers of
a published task alone and comes before any parameter is validated. No parameter says who the
reviewer is. The item is taken as text, so that a malformed one is the same not found as one that
does not exist. The annotators' list has routes of its own and nothing of an answer.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from pydantic import StringConstraints

from app.core.envelope import ok
from app.core.schemas import ApiResponse
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    Limit,
    Offset,
    ReviewGrant,
    RunTypeQuery,
    TaskId,
    TimeZoneQuery,
    headers,
    locale_of,
    no_store,
    search_of,
)
from app.modules.task.router.review_workspace import ActingRolePath
from app.modules.task.schemas.review_list import ReviewListItemData, ReviewUnitPageData
from app.modules.task.search_rules import SEARCH_MAX_LENGTH
from app.modules.task.service import ReviewListService, ReviewQuery, get_review_list_service
from app.modules.task.work_states import ReviewUnitState

__all__ = ["router"]

router = APIRouter()

Units = Annotated[ReviewListService, Depends(get_review_list_service)]

_TASK = "/tasks/{taskId}/acting-roles/{actingRole}"


@router.get(
    f"{_TASK}/review-units",
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}),
        404: ERROR,
        422: ERROR,
    },
)
async def list_review_units(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    grant: ReviewGrant,
    service: Units,
    run_type: RunTypeQuery,
    state: Annotated[
        ReviewUnitState | None, Query(description="Keep the units in one state.")
    ] = None,
    search: Annotated[
        str | None,
        StringConstraints(strip_whitespace=True, max_length=SEARCH_MAX_LENGTH),
        Query(
            description="Keep the units with these words in what the list shows of the item, the "
            "annotator, the state and the time, or in an input column. Answers and statistics are "
            "not looked at. Blanks around them do not count; only blanks are no search."
        ),
    ] = None,
    time_zone: TimeZoneQuery = None,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[ReviewUnitPageData]:
    """List the caller's review units of one annotation stage, in the stage's list order.

    A unit is what one annotator submitted for one item; the units of an item stand together. They
    are the ones the left column of the review workspace has. The total counts those that match,
    and `unitCount` all of them. While the caller still has to submit an annotation of an item
    himself, its rows are there without anything that says what others answered: `review` is null.
    When the answers of an item are too large for a page, the row says so and they are asked for on
    their own. A task that cannot be seen is reported as not found.
    """
    query = ReviewQuery(state, search_of(search, time_zone))
    page = await service.list(grant, run_type, query, limit, offset, locale_of(request))
    no_store(response, by_language=True)
    return ok(page, request)


@router.get(
    f"{_TASK}/review-items/{{datasetItemId}}",
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER}),
        404: ERROR,
        409: ERROR,
        422: ERROR,
    },
)
async def get_review_item(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    item_id: Annotated[str, Path(alias="datasetItemId", description="The item's ID.")],
    grant: ReviewGrant,
    service: Units,
    run_type: RunTypeQuery,
) -> ApiResponse[ReviewListItemData]:
    """Return the answers of one item that were too large for a page of the list.

    It has the statistics of the item and the answers of the caller's own units of it. It is
    refused while the caller still has to submit an annotation of the item himself, whether he has
    a unit of it or not. An item without a unit of the caller, one of another stage and one that
    does not exist are all reported as not found.
    """
    data = await service.item(grant, run_type, item_id)
    no_store(response, by_language=False)
    return ok(data, request)
