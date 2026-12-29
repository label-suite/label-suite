"""Saving and submitting an annotator's answer (spec 04-02 §儲存草稿與提交).

``updateAnnotationDraft`` and ``updateAnnotationSubmission`` go through ``WorkspaceGrant``, the
one of the workspace's reads, which comes before any parameter is validated. The body is no
parameter: it is read within its limit only after the grant, so nobody without the cell learns
anything from its checks. An item that is not the caller's own is answered like one that does not
exist, before its content is looked at, so its ID is taken as text and no malformed one is a
``422``.

After the response of a submission, and never before, the queue of waiting reviews is asked to look
at the run: nothing of the reviews may lengthen an annotator's request (Hard Rule 6).
"""

from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Path, Request, Response

from app.core.envelope import ok
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.errors import AnnotationRequestTooLargeError
from app.modules.task.router.annotation_workspace import ActingRolePath
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    RunTypeQuery,
    TaskId,
    WorkspaceGrant,
    headers,
    json_body_schema,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import (
    ANNOTATION_REQUEST_MAX_BYTES,
    AnnotationSubmissionData,
    AnnotationWriteData,
    AnnotationWriteRequest,
)
from app.modules.task.service import AnnotationWriteService, get_annotation_write_service
from app.modules.task.service.review_backlog import ReviewBacklogQueue, get_review_backlog_queue

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUEST_MODELS: tuple[type[RequestModel], ...] = (AnnotationWriteRequest,)
"""The request models the routes read themselves; registered as OpenAPI components."""

Writes = Annotated[AnnotationWriteService, Depends(get_annotation_write_service)]
Backlog = Annotated[ReviewBacklogQueue, Depends(get_review_backlog_queue)]
ItemId = Annotated[str, Path(alias="datasetItemId", description="The item's ID.")]

_ITEM = "/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}"
_RESPONSES: dict[int | str, dict[str, object]] = {
    **headers(**{"Cache-Control": NO_STORE_HEADER}),
    **{code: ERROR for code in (400, 404, 409, 413, 422)},
}


async def _read(request: Request) -> AnnotationWriteRequest:
    return await read_json_body(
        request,
        AnnotationWriteRequest,
        limit=ANNOTATION_REQUEST_MAX_BYTES,
        too_large=AnnotationRequestTooLargeError,
    )


@router.put(
    f"{_ITEM}/annotation-draft",
    openapi_extra=json_body_schema(AnnotationWriteRequest),
    responses=_RESPONSES,
)
async def update_annotation_draft(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    item_id: ItemId,
    grant: WorkspaceGrant,
    service: Writes,
    run_type: RunTypeQuery,
) -> ApiResponse[AnnotationWriteData]:
    """Save the caller's whole answer to one of their own items as a draft.

    It takes the place of what was saved before and need not be complete, but everything in it
    has to fit the task's settings and the item. The same content again changes nothing and
    returns what is stored. An answer that was submitted cannot be saved as a draft any more. An
    item that is not the caller's own in this stage and a task that cannot be seen are both
    reported as not found. A different answer to an item whose review was sent is refused with
    ``ANNOTATION_IN_REVIEW``, and one to a settled item of the official run with
    ``ANNOTATION_FINALIZED``.
    """
    written = await service.write(grant, run_type, item_id, await _read(request), "draft")
    no_store(response, by_language=False)
    return ok(
        AnnotationWriteData(
            status=written.status, saved_at=written.saved_at, revision=written.revision
        ),
        request,
    )


@router.put(
    f"{_ITEM}/annotation-submission",
    openapi_extra=json_body_schema(AnnotationWriteRequest),
    responses=_RESPONSES,
)
async def update_annotation_submission(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    item_id: ItemId,
    grant: WorkspaceGrant,
    service: Writes,
    run_type: RunTypeQuery,
    background: BackgroundTasks,
    reviews: Backlog,
) -> ApiResponse[AnnotationSubmissionData]:
    """Submit the caller's whole answer to one of their own items.

    Every output type needs an answer, or "unable to determine" with a reason; everything that
    is missing or does not fit is reported at once. The same content again changes nothing. A
    submitted answer can be changed and submitted again, except by somebody who also reviews or
    leads the task. The result names the caller's next item that is not submitted yet. An item
    that is not the caller's own in this stage and a task that cannot be seen are both reported
    as not found. A different answer to an item whose review was sent is refused with
    ``ANNOTATION_IN_REVIEW``, and one to a settled item of the official run with
    ``ANNOTATION_FINALIZED``.
    """
    written = await service.write(grant, run_type, item_id, await _read(request), "submission")
    background.add_task(reviews.clear, written.backlog)
    no_store(response, by_language=False)
    return ok(
        AnnotationSubmissionData(
            status=written.status,
            saved_at=written.saved_at,
            revision=written.revision,
            next_item_id=written.next_item_id,
        ),
        request,
    )
