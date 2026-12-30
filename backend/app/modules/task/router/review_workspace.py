"""A reviewer's side of the annotation workspace (spec 04-02; annotation-review-unit).

``getReviewWorkspace``, ``listReviewWorkspaceUnits``, ``getReviewWorkspaceUnit``,
``updateReviewDraft``, ``updateReviewSubmission`` and ``getReviewGuidelineFile`` go through
``ReviewGrant``, which lets in the reviewers of a published task alone and comes before any
parameter is validated; a file is there for its project leaders as well (``GuidelineGrant``). No
parameter says who the reviewer is or which round it is. The unit, the
group and the place of a file are taken as text, so that a malformed one is the same not found as
one that does not exist. The body of a write is read within its limit only after the grant. A file
is an exception to the envelope.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from starlette.responses import StreamingResponse

from app.core.envelope import ok
from app.core.schemas import ApiResponse, PaginatedResponse, RequestModel
from app.modules.task.errors import AnnotationRequestTooLargeError
from app.modules.task.guideline_attachments import may_be_inline
from app.modules.task.request_body import invalid_places
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    GuidelineGrant,
    GuidelineRolePath,
    Limit,
    Offset,
    ReviewerRolePath,
    ReviewGrant,
    RunTypeQuery,
    TaskId,
    headers,
    json_body_schema,
    locale_of,
    no_store,
    read_json_body,
)
from app.modules.task.router.guideline_files import (
    FILE_RESPONSES,
    VERSION_REQUIRED,
    GuidelineFileResponse,
    file_place,
    guideline_version,
)
from app.modules.task.schemas import ANNOTATION_REQUEST_MAX_BYTES
from app.modules.task.schemas.review_submission import (
    ReviewSubmissionData,
    ReviewSubmissionRequest,
)
from app.modules.task.schemas.review_workspace import (
    REVIEW_DRAFT_REQUEST_MAX_BYTES,
    ReviewDraftRequest,
    ReviewDraftSavedData,
    ReviewWorkspaceData,
    ReviewWorkspaceUnitContentData,
    ReviewWorkspaceUnitData,
)
from app.modules.task.service import (
    ReviewDraftService,
    ReviewGuidelineService,
    ReviewWorkspaceService,
    WantedUnit,
    get_review_draft_service,
    get_review_guideline_service,
    get_review_workspace_service,
)
from app.modules.task.service.problems import ANSWER_PROBLEM_MESSAGES
from app.modules.task.service.review_drafts import DecisionsError
from app.modules.task.service.review_submission import (
    ReviewOutputsError,
    ReviewSubmissionService,
    get_review_submission_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUEST_MODELS: tuple[type[RequestModel], ...] = (ReviewDraftRequest, ReviewSubmissionRequest)
"""The request models the routes read themselves; registered as OpenAPI components."""

Workspace = Annotated[ReviewWorkspaceService, Depends(get_review_workspace_service)]
Drafts = Annotated[ReviewDraftService, Depends(get_review_draft_service)]
Submissions = Annotated[ReviewSubmissionService, Depends(get_review_submission_service)]
Guideline = Annotated[ReviewGuidelineService, Depends(get_review_guideline_service)]
UnitId = Annotated[str, Path(alias="unitId", description="The review unit's ID.")]

_TASK = "/tasks/{taskId}/acting-roles/{actingRole}"
_BY_LANGUAGE = headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER})
_PRIVATE = headers(**{"Cache-Control": NO_STORE_HEADER})


def _refusals(*codes: int) -> dict[int | str, dict[str, object]]:
    return {code: ERROR for code in codes}


@router.get(f"{_TASK}/review-workspace", responses={**_BY_LANGUAGE, **_refusals(404, 409, 422)})
async def get_review_workspace(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    grant: ReviewGrant,
    service: Workspace,
    run_type: RunTypeQuery,
    item_id: Annotated[
        str | None,
        Query(alias="datasetItemId", description="The item to open; any value is accepted."),
    ] = None,
    annotator_id: Annotated[
        str | None,
        Query(
            alias="annotatorId",
            description="The annotator's membership whose work to open; any value is accepted.",
        ),
    ] = None,
) -> ApiResponse[ReviewWorkspaceData]:
    """Return the frame of a reviewer's workspace: progress, instructions and what to open.

    The unit to open is the one asked for, whoever reviews it; without an annotator it is the
    first of the caller's units on that item. When there is none it is the first of the caller's
    units that can be opened, and nothing says that it was replaced. An item the caller still has
    to annotate cannot be opened, whatever annotator is asked for. The names of the output types
    follow the request's language. A task that cannot be seen is reported as not found.
    """
    wanted = WantedUnit(item_id, annotator_id)
    data = await service.open(grant, run_type, wanted, locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)


@router.get(f"{_TASK}/review-workspace-units", responses={**_BY_LANGUAGE, **_refusals(404, 422)})
async def list_review_workspace_units(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    grant: ReviewGrant,
    service: Workspace,
    run_type: RunTypeQuery,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[PaginatedResponse[ReviewWorkspaceUnitData]]:
    """List the caller's review units in the stage's list order, the units of an item together.

    A unit whose item the caller still has to annotate is listed as blocked, without anything of
    the annotation. There is no filter and no other order. Counts in a summary follow the request's
    language. A task that cannot be seen is reported as not found.
    """
    page = await service.units(grant, run_type, limit, offset, locale_of(request))
    no_store(response, by_language=True)
    return ok(page, request)


@router.get(
    f"{_TASK}/review-workspace-units/{{unitId}}",
    responses={**_PRIVATE, **_refusals(404, 409, 422)},
)
async def get_review_workspace_unit(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    unit_id: UnitId,
    grant: ReviewGrant,
    service: Workspace,
    run_type: RunTypeQuery,
) -> ApiResponse[ReviewWorkspaceUnitContentData]:
    """Return one review unit: the question, the submitted annotation and what can be done.

    The marks of the answers, the entities to choose from and the caller's saved decisions are
    there only when the caller can review the unit now. A saved decision on an answer that has
    changed since is left out and counted. An item the caller still has to annotate is refused
    before the unit is looked at. A unit that is not in this stage and a task that cannot be seen
    are both reported as not found.
    """
    data = await service.unit_content(grant, run_type, unit_id)
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    f"{_TASK}/review-workspace-units/{{unitId}}/review-draft",
    openapi_extra=json_body_schema(ReviewDraftRequest),
    responses={**_PRIVATE, **_refusals(404, 409, 413, 422)},
)
async def update_review_draft(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    unit_id: UnitId,
    grant: ReviewGrant,
    service: Drafts,
    run_type: RunTypeQuery,
) -> ApiResponse[ReviewDraftSavedData]:
    """Save all of the caller's decisions on a unit, in the place of those saved before.

    Nobody else can read them or learn of them, and nothing is sent. The same decisions again
    change nothing. Decisions saved from another window since the revision are not overwritten. A
    unit the caller cannot review now, or whose item the caller still has to annotate, is refused.
    A unit that is not in this stage and a task that cannot be seen are both reported as not found.
    """
    body = await read_json_body(
        request,
        ReviewDraftRequest,
        limit=REVIEW_DRAFT_REQUEST_MAX_BYTES,
        too_large=AnnotationRequestTooLargeError,
    )
    try:
        data = await service.save(grant, run_type, unit_id, body)
    except DecisionsError as error:
        raise invalid_places(
            [
                (("decisions", place, "outputType"), code, ANSWER_PROBLEM_MESSAGES[code])
                for place, code in error.problems
            ]
        ) from None
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    f"{_TASK}/review-workspace-units/{{unitId}}/review-submission",
    openapi_extra=json_body_schema(ReviewSubmissionRequest),
    responses={**_PRIVATE, **_refusals(400, 404, 409, 413, 422)},
)
async def update_review_submission(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ReviewerRolePath,
    unit_id: UnitId,
    grant: ReviewGrant,
    service: Submissions,
    run_type: RunTypeQuery,
) -> ApiResponse[ReviewSubmissionData]:
    """Send the caller's whole review of a unit, or change the one sent before.

    When everything is accepted and no answer was changed the unit is settled, otherwise it is in
    dispute; the platform compares the answers itself. Everything that is missing or does not fit
    is reported at once. The same review again changes nothing. A review of an answer the
    annotator has changed since, and one from a window that has not seen the last review, are
    refused. A unit the caller cannot review now, or whose item the caller still has to annotate,
    is refused before anything else is told of it. The result names the caller's next unit. A unit
    that is not in this stage and a task that cannot be seen are both reported as not found.
    """
    body = await read_json_body(
        request,
        ReviewSubmissionRequest,
        limit=ANNOTATION_REQUEST_MAX_BYTES,
        too_large=AnnotationRequestTooLargeError,
    )
    try:
        data = await service.submit(grant, run_type, unit_id, body)
    except ReviewOutputsError as error:
        raise invalid_places(
            [
                (
                    ("outputs",) if place is None else ("outputs", place, "outputType"),
                    code,
                    ANSWER_PROBLEM_MESSAGES[code],
                )
                for place, code in error.problems
            ]
        ) from None
    no_store(response, by_language=False)
    return ok(data, request)


@router.get(
    f"{_TASK}/review-guideline-files/{{group}}/{{index}}",
    openapi_extra=VERSION_REQUIRED,
    response_class=StreamingResponse,
    responses={**FILE_RESPONSES, 422: ERROR},
)
async def get_review_guideline_file(
    request: Request,
    _task_id: TaskId,
    _acting_role: GuidelineRolePath,
    group: Annotated[
        str,
        Path(
            description="Whom the instructions are for.",
            json_schema_extra={"enum": ["annotator", "reviewer"]},
        ),
    ],
    index: Annotated[str, Path(description="The file's place in the list, from 0.")],
    grant: GuidelineGrant,
    service: Guideline,
    run_type: RunTypeQuery,
) -> StreamingResponse:
    """Return one file of the instructions for annotators or for reviewers, as it was uploaded.

    The files are those of the version the stage's run was published with, and the version sent
    has to be that one. A PDF may be shown inside a page; every other type is a download, and a
    type that is not supported is sent as plain bytes. A file that does not exist, one of another
    version and a task that cannot be seen are all reported as not found.
    """
    file = await service.file(grant, run_type, guideline_version(request), group, file_place(index))
    return GuidelineFileResponse(file, inline=may_be_inline(file.media_type))
