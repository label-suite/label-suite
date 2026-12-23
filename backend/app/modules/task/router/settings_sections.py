"""Routes of the guideline, sampling and review sections of a task's settings.

Spec 03-03 §標記說明, §抽樣設定, §審核設定; api-contract.md.

The guideline save uses ``task.detail.edit`` with the step-4 condition
``TASK_GUIDELINE_WRITABLE``; the sampling save uses ``task.detail.edit`` with
``TASK_DRAFT_ONLY``; the review roster's read and save use ``task.members.manage``, the
save with ``TASK_DRAFT_ONLY``; the attachment download uses ``task.detail.view``. A path that
is not a UUID, a task that does not exist or is archived, and a caller without an effective
role all get the same ``404``; so does a version, group or index that is malformed or
does not exist, after authorization.

The writes declare no ``Body`` parameter, so FastAPI never reads their bodies: the grant
and its condition decide first, and only then is the multipart request read within its
limits (``413`` beyond; ``422`` for an unknown part, a second ``payload`` or an unsafe
file name, naming neither). The download is a file, an envelope exception: always an
attachment, never shown inline, and kept out of HTTP caches.
"""

import re
import urllib.parse
from collections.abc import Iterator
from typing import Annotated, Any, BinaryIO

from fastapi import APIRouter, Depends, Path, Request, Response
from starlette.responses import StreamingResponse
from starlette.types import Receive, Scope, Send

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.creation_options import GUIDELINE_ATTACHMENTS_MAX_COUNT
from app.modules.task.errors import TaskSettingsInvalidError, TaskSettingsRequestTooLargeError
from app.modules.task.multipart_form import (
    FormLimits,
    get_guideline_form_limits,
    guideline_form,
)
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    DetailGrant,
    TaskId,
    headers,
    json_body_schema,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    GuidelineGroup,
    TaskGuidelineFields,
    TaskReviewRosterData,
    TaskReviewRosterUpdate,
    TaskSamplingUpdate,
    TaskSettingsDetailData,
)
from app.modules.task.service import (
    TASK_DRAFT_ONLY,
    TASK_GUIDELINE_WRITABLE,
    TaskGuidelineUpdateService,
    TaskSectionUpdateService,
    get_task_guideline_update_service,
    get_task_section_update_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUIRE_GUIDELINE = require_permission(
    PermissionKey.TASK_DETAIL_EDIT, task_id_param="taskId", conditions=(TASK_GUIDELINE_WRITABLE,)
)
GuidelineGrant = Annotated[AccessGrant, Depends(REQUIRE_GUIDELINE)]
REQUIRE_EDIT = require_permission(
    PermissionKey.TASK_DETAIL_EDIT, task_id_param="taskId", conditions=(TASK_DRAFT_ONLY,)
)
EditGrant = Annotated[AccessGrant, Depends(REQUIRE_EDIT)]
Sections = Annotated[TaskSectionUpdateService, Depends(get_task_section_update_service)]
REQUIRE_MEMBERS = require_permission(PermissionKey.TASK_MEMBERS_MANAGE, task_id_param="taskId")
MembersGrant = Annotated[AccessGrant, Depends(REQUIRE_MEMBERS)]
REQUIRE_ROSTER = require_permission(
    PermissionKey.TASK_MEMBERS_MANAGE, task_id_param="taskId", conditions=(TASK_DRAFT_ONLY,)
)
RosterGrant = Annotated[AccessGrant, Depends(REQUIRE_ROSTER)]
Guidelines = Annotated[TaskGuidelineUpdateService, Depends(get_task_guideline_update_service)]
RequestLimits = Annotated[FormLimits, Depends(get_guideline_form_limits)]

REQUEST_MODELS: tuple[type[RequestModel], ...] = (
    TaskGuidelineFields,
    TaskSamplingUpdate,
    TaskReviewRosterUpdate,
)
"""The request models the section writes read themselves; registered as OpenAPI components."""

_WRITE_RESPONSES: dict[int | str, dict[str, Any]] = {
    **headers(**{"Cache-Control": NO_STORE_HEADER}),
    **{code: ERROR for code in (400, 404, 409, 413, 422)},
}

_POSITIVE = re.compile(r"[1-9][0-9]{0,8}")
_NON_NEGATIVE = re.compile(r"0|[1-9][0-9]{0,8}")
_GUIDELINE_GROUPS: tuple[GuidelineGroup, ...] = ("annotator", "reviewer")


def _guideline_multipart_schema() -> dict[str, object]:
    """Describe the guideline save's multipart body; ``payload`` refers to its component."""
    files: dict[str, object] = {
        "type": "array",
        "items": {"type": "string", "format": "binary"},
        "maxItems": GUIDELINE_ATTACHMENTS_MAX_COUNT,
    }
    properties: dict[str, object] = {
        "payload": {
            "type": "string",
            "contentMediaType": "application/json",
            "contentSchema": {"$ref": "#/components/schemas/TaskGuidelineFields"},
        },
    }
    properties.update({group: files for group in ATTACHMENT_GROUPS})
    return {
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "additionalProperties": False,
                        "properties": properties,
                        "required": ["payload"],
                    },
                    "encoding": {"payload": {"contentType": "application/json"}},
                }
            },
        }
    }


@router.put(
    "/tasks/{taskId}/task-guideline",
    openapi_extra=_guideline_multipart_schema(),
    responses=_WRITE_RESPONSES,
)
async def update_task_guideline(
    request: Request,
    response: Response,
    _task_id: TaskId,
    grant: GuidelineGrant,
    service: Guidelines,
    limits: RequestLimits,
) -> ApiResponse[TaskSettingsDetailData]:
    """Save a task's guideline: both groups' text and attachments, and whether it is shown.

    Only callers who may edit the task's settings may save, while the task is a draft or
    waits for IAA confirmation; whether the guideline is shown before annotating starts
    changes only in a draft. Attachments to keep are named by their index in the current
    version; new attachments follow them. A change of a text or an attachment makes a new
    guideline version; the previous ones stay downloadable. The revision last read must be
    sent back. Nothing is saved when any check fails.
    """
    async with guideline_form(
        request,
        TaskGuidelineFields,
        limits=limits,
        too_large=TaskSettingsRequestTooLargeError,
        invalid=TaskSettingsInvalidError,
    ) as form:
        data = await service.update(grant, form.fields, form.attachments)
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    "/tasks/{taskId}/task-sampling",
    openapi_extra=json_body_schema(TaskSamplingUpdate),
    responses=_WRITE_RESPONSES,
)
async def update_task_sampling(
    request: Request, response: Response, _task_id: TaskId, grant: EditGrant, service: Sections
) -> ApiResponse[TaskSettingsDetailData]:
    """Save a draft task's sampling: the sample per round, the fewest annotators, isolation.

    Only callers who may edit the task's settings may save, and only while the task is a
    draft. The whole section is saved at once and nothing is saved when any value fails
    its check. Turning data isolation off needs the caller's confirmation in the request;
    each real change of isolation is recorded and shown as the last change. The revision
    last read must be sent back.
    """
    update = await read_json_body(request, TaskSamplingUpdate)
    data = await service.update_sampling(grant, update)
    no_store(response, by_language=False)
    return ok(data, request)


@router.get(
    "/tasks/{taskId}/task-review-roster",
    responses={**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR},
)
async def get_task_review_roster(
    request: Request, response: Response, _task_id: TaskId, grant: MembersGrant, service: Sections
) -> ApiResponse[TaskReviewRosterData]:
    """Return the reviewers who can be put on a task's review roster, with the revision.

    Only callers who may manage the task's members get them. Every active reviewer of the
    task is listed, those on the roster first in roster order, each named without an
    Email. It stays readable after the task leaves draft.
    """
    data = await service.review_roster(grant)
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    "/tasks/{taskId}/task-review-roster",
    openapi_extra=json_body_schema(TaskReviewRosterUpdate),
    responses=_WRITE_RESPONSES,
)
async def update_task_review_roster(
    request: Request, response: Response, _task_id: TaskId, grant: RosterGrant, service: Sections
) -> ApiResponse[TaskSettingsDetailData]:
    """Save a draft task's review roster: the reviewers in order and who also arbitrates.

    Only callers who may manage the task's members may save, and only while the task is a
    draft. At least one reviewer is needed, and at least one who does not arbitrate; every
    listed person must be an active reviewer of the task. A disabled reviewer keeps their
    place for when they are enabled again. The revision last read must be sent back; a
    member change since then makes it out of date. Nothing is saved when any check fails.
    """
    update = await read_json_body(request, TaskReviewRosterUpdate)
    data = await service.update_review_roster(grant, update)
    no_store(response, by_language=False)
    return ok(data, request)


class _AttachmentResponse(StreamingResponse):
    """Streams an open attachment and closes it whatever happens."""

    def __init__(self, stream: BinaryIO, media_type: str, file_name: str, size: int) -> None:
        self._stream = stream

        def chunks() -> Iterator[bytes]:
            while chunk := stream.read(64 * 1024):
                yield chunk

        quoted = urllib.parse.quote(file_name, safe="")
        super().__init__(
            chunks(),
            media_type=media_type,
            headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{quoted}",
                "Content-Length": str(size),
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._stream.close()


_FILE_HEADERS = ("Content-Disposition", "Content-Length", "Cache-Control", "X-Content-Type-Options")


@router.get(
    "/tasks/{taskId}/task-guideline-attachments/{versionNo}/{group}/{index}",
    response_class=StreamingResponse,
    responses={
        200: {
            "content": {
                "application/octet-stream": {"schema": {"type": "string", "format": "binary"}}
            },
            "headers": {key: {"schema": {"type": "string"}} for key in _FILE_HEADERS},
        },
        401: ERROR,
        403: ERROR,
        404: ERROR,
        500: ERROR,
    },
)
async def get_task_guideline_attachment(
    _task_id: TaskId,
    version_no: Annotated[str, Path(alias="versionNo", description="The guideline version.")],
    group: Annotated[str, Path(description="annotator or reviewer.")],
    index: Annotated[str, Path(description="The attachment's place in the group, from 0.")],
    grant: DetailGrant,
    service: Guidelines,
) -> StreamingResponse:
    """Download one attachment of a guideline version, named by group and place.

    Only callers who may view the task's details may download, project leaders and
    reviewers alike. A version, group or place that does not exist is reported as not
    found. The file is always downloaded, never shown in the page.
    """
    if (
        _POSITIVE.fullmatch(version_no) is None
        or _NON_NEGATIVE.fullmatch(index) is None
        or group not in _GUIDELINE_GROUPS
    ):
        raise NotFoundError
    checked: GuidelineGroup = "annotator" if group == "annotator" else "reviewer"
    file = await service.attachment(grant, int(version_no), checked, int(index))
    return _AttachmentResponse(file.stream, file.media_type, file.file_name, file.byte_size)
