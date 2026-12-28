"""An annotator's instructions in the workspace: their files, and that they were read (04-02).

``getAnnotationGuidelineFile`` and ``updateAnnotationGuidelineConfirmation`` go through
``WorkspaceGrant``, which comes before any parameter is validated. There is no parameter for a
group or a version number. The place and the version of a file are taken as text, so that a
malformed one is the same not found as one that does not exist. A file is an exception to the
envelope; only a PDF may be shown inside a page. The body of a confirmation is read only after the
grant.
"""

import re
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response
from starlette.responses import StreamingResponse

from app.core.envelope import ok
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.guideline_attachments import may_be_inline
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
from app.modules.task.router.guideline_files import FILE_RESPONSES, GuidelineFileResponse
from app.modules.task.schemas import GuidelineConfirmationData, GuidelineConfirmationUpdate
from app.modules.task.service import (
    AnnotationGuidelineService,
    get_annotation_guideline_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUEST_MODELS: tuple[type[RequestModel], ...] = (GuidelineConfirmationUpdate,)
"""The request models the routes read themselves; registered as OpenAPI components."""

Guideline = Annotated[AnnotationGuidelineService, Depends(get_annotation_guideline_service)]

_PLACE = re.compile(r"0|[1-9][0-9]{0,8}")
_VERSION = "guidelineId"
_VERSION_REQUIRED: dict[str, object] = {
    "parameters": [
        {
            "name": _VERSION,
            "in": "query",
            "required": True,
            "description": "The version the workspace was opened with.",
            "schema": {"type": "string"},
        }
    ]
}
"""Documented as required but read by the route itself: a declared parameter that is missing would
be a ``422``, and here it has to be the same not found as every other version."""


@router.get(
    "/tasks/{taskId}/acting-roles/{actingRole}/annotation-guideline-files/{index}",
    openapi_extra=_VERSION_REQUIRED,
    response_class=StreamingResponse,
    responses={**FILE_RESPONSES, 422: ERROR},
)
async def get_annotation_guideline_file(
    request: Request,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    index: Annotated[str, Path(description="The file's place in the list, from 0.")],
    grant: WorkspaceGrant,
    service: Guideline,
    run_type: RunTypeQuery,
) -> StreamingResponse:
    """Return one file of the instructions for annotators, as it was uploaded.

    The files are those of the version the caller's round or official run was published with. The
    version sent has to be that one: after a change of the round nothing of another version is
    returned in its place. A PDF may be shown inside a page; every other type is a download, and
    a type that is not supported is sent as plain bytes. A file that does not exist, one the
    caller may not read and a task that cannot be seen are all reported as not found.
    """
    place = int(index) if _PLACE.fullmatch(index) else None
    guideline_id = request.query_params.get(_VERSION)
    file = await service.file(grant, run_type, guideline_id, place)
    return GuidelineFileResponse(file, inline=may_be_inline(file.media_type))


@router.put(
    "/tasks/{taskId}/acting-roles/{actingRole}/annotation-guideline-confirmation",
    openapi_extra=json_body_schema(GuidelineConfirmationUpdate),
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER}),
        **{code: ERROR for code in (404, 413, 422)},
    },
)
async def update_annotation_guideline_confirmation(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    grant: WorkspaceGrant,
    service: Guideline,
) -> ApiResponse[GuidelineConfirmationData]:
    """Record that the caller has read the instructions of the round they work in.

    It counts for the account and this version, so it is not asked again on another device or in
    another round with the same version. Sending it again changes nothing, and when no
    confirmation is asked for nothing is recorded. A version that is not the current one of the
    stage, and a task that cannot be seen, are reported as not found. Whether somebody has
    confirmed never keeps them from reading or answering an item.
    """
    body = await read_json_body(request, GuidelineConfirmationUpdate)
    await service.confirm(grant, body.run_type, body.guideline_id)
    no_store(response, by_language=False)
    return ok(GuidelineConfirmationData(guideline_confirmation_required=False), request)
