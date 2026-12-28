"""Routes of a draft task's dataset while its settings are edited (#1200 api-contract.md).

``getTaskDataset`` and ``getTaskLabelPreview`` need the ``task.detail.edit`` and
``dataset.ingestion.view`` cells; ``updateTaskDataset`` and ``createTaskDatasetImpact`` need
``dataset.ingestion.create`` as well. The cells are decided in that order and the draft
condition last, so a caller without one of them never learns the task's status.

The writes declare no ``Body`` parameter: the grants, and for ``updateTaskDataset`` also the
``X-Expected-Revision`` header, are decided before anything of the body is read. The new files
can take minutes to arrive, which is why that ``revision`` is a header and not in ``payload``.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.dataset_form import (
    get_task_dataset_form_limits,
    task_dataset_form,
    task_dataset_multipart_schema,
)
from app.modules.task.multipart_form import FormLimits
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    TaskId,
    headers,
    json_body_schema,
    locale_of,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import (
    TaskBasicInfoImpactData,
    TaskDatasetChange,
    TaskDatasetData,
    TaskDatasetImpactChange,
    TaskDatasetImpactDraft,
    TaskDatasetUpdateFields,
    TaskLabelPreviewData,
    TaskSettingsDetailData,
)
from app.modules.task.service import (
    TASK_DRAFT_ONLY,
    TaskDatasetReadingService,
    TaskDatasetUpdateService,
    get_task_dataset_reading_service,
    get_task_dataset_update_service,
)

__all__ = ["EXPECTED_REVISION_HEADER", "REQUEST_MODELS", "router"]

router = APIRouter()

REQUEST_MODELS: tuple[type[RequestModel], ...] = (
    TaskDatasetUpdateFields,
    TaskDatasetChange,
    TaskDatasetImpactDraft,
    TaskDatasetImpactChange,
)
"""The request models the writes read themselves; registered as OpenAPI components."""

REQUIRE_EDIT = require_permission(PermissionKey.TASK_DETAIL_EDIT, task_id_param="taskId")
REQUIRE_VIEW = require_permission(PermissionKey.DATASET_INGESTION_VIEW, task_id_param="taskId")
REQUIRE_DRAFT_VIEW = require_permission(
    PermissionKey.DATASET_INGESTION_VIEW, task_id_param="taskId", conditions=(TASK_DRAFT_ONLY,)
)
REQUIRE_DRAFT_CREATE = require_permission(
    PermissionKey.DATASET_INGESTION_CREATE, task_id_param="taskId", conditions=(TASK_DRAFT_ONLY,)
)


async def require_dataset_reading(
    _edit: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    grant: Annotated[AccessGrant, Depends(REQUIRE_DRAFT_VIEW)],
) -> AccessGrant:
    """Return the grant of a caller who may edit the draft and view its dataset."""
    return grant


async def require_dataset_replacement(
    _edit: Annotated[AccessGrant, Depends(REQUIRE_EDIT)],
    _view: Annotated[AccessGrant, Depends(REQUIRE_VIEW)],
    grant: Annotated[AccessGrant, Depends(REQUIRE_DRAFT_CREATE)],
) -> AccessGrant:
    """Return the grant of a caller who may edit the draft, view its dataset and import one."""
    return grant


ReadingGrant = Annotated[AccessGrant, Depends(require_dataset_reading)]
ReplacementGrant = Annotated[AccessGrant, Depends(require_dataset_replacement)]
Reading = Annotated[TaskDatasetReadingService, Depends(get_task_dataset_reading_service)]
Updating = Annotated[TaskDatasetUpdateService, Depends(get_task_dataset_update_service)]
RequestLimits = Annotated[FormLimits, Depends(get_task_dataset_form_limits)]

EXPECTED_REVISION_HEADER = "X-Expected-Revision"
ExpectedRevision = Annotated[
    str,
    Header(
        alias=EXPECTED_REVISION_HEADER,
        min_length=1,
        max_length=64,
        description="The revision of the task settings last read.",
    ),
]

_READ_RESPONSES: dict[int | str, dict[str, Any]] = {
    **headers(**{"Cache-Control": NO_STORE_HEADER}),
    **{code: ERROR for code in (404, 409)},
}
_WRITE_RESPONSES: dict[int | str, dict[str, Any]] = {
    **headers(**{"Cache-Control": NO_STORE_HEADER}),
    **{code: ERROR for code in (400, 404, 409, 413, 422)},
}


@router.get("/tasks/{taskId}/task-dataset", responses=_READ_RESPONSES)
async def get_task_dataset(
    request: Request, response: Response, _task_id: TaskId, grant: ReadingGrant, service: Reading
) -> ApiResponse[TaskDatasetData]:
    """Return what a draft task's basic info needs of its imported files.

    Only project leaders who may edit the task and view its dataset get it, and only while
    the task is a draft. It tells each source file's name and size, the columns that every
    file with records has as public ones, the first three records of those columns and the
    shape of the first twenty. There is no way to ask for more records. ``dataset`` is null
    for a task without a dataset. A task that does not exist, is archived or that the caller
    holds no role in is reported as not found.
    """
    data = await service.get(grant)
    no_store(response, by_language=False)
    return ok(data, request)


@router.get("/tasks/{taskId}/task-label-preview", responses=_READ_RESPONSES)
async def get_task_label_preview(
    request: Request, response: Response, _task_id: TaskId, grant: ReadingGrant, service: Reading
) -> ApiResponse[TaskLabelPreviewData]:
    """Return the first record of a draft task's dataset for the label settings' preview.

    The same callers as reading the dataset get it. It holds the columns stored as input or
    evidence only, with nothing about the source file. ``record`` is null for a task without
    a dataset.
    """
    data = await service.label_preview(grant)
    no_store(response, by_language=False)
    return ok(data, request)


@router.post(
    "/tasks/{taskId}/task-dataset-impacts",
    openapi_extra=json_body_schema(TaskDatasetImpactDraft),
    responses=_WRITE_RESPONSES,
)
async def create_task_dataset_impact(
    request: Request,
    response: Response,
    _task_id: TaskId,
    grant: ReplacementGrant,
    service: Updating,
) -> ApiResponse[TaskBasicInfoImpactData]:
    """Report what changing a draft task's source files would reset, without saving it.

    Call it before sending the files: everything that can be told without them is checked.
    The same callers, task status and revision as the save apply. Each setting that would
    change is listed with its current value and the value after the save; the save still needs
    a confirmation when nothing is listed.
    """
    draft = await read_json_body(request, TaskDatasetImpactDraft)
    data = await service.impact(grant, draft, locale_of(request))
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    "/tasks/{taskId}/task-dataset",
    openapi_extra=task_dataset_multipart_schema(),
    responses=_WRITE_RESPONSES,
)
async def update_task_dataset(
    request: Request,
    response: Response,
    _task_id: TaskId,
    grant: ReplacementGrant,
    expected_revision: ExpectedRevision,
    service: Updating,
    limits: RequestLimits,
) -> ApiResponse[TaskSettingsDetailData]:
    """Change a draft task's source files and save its whole basic info with them.

    Adding, removing or replacing files and giving a task its first ones all work the same:
    the kept files and the new ones become the next version of the dataset, and the task is
    bound to it. All of it is saved, or none. Only project leaders who may edit the task, view
    its dataset and import one may save, and only while the task is a draft. The revision last
    read must be sent back; one that is out of date is refused before the files are received.
    The platform's own record count decides the sample of each round.
    """
    await service.precheck(grant, expected_revision)
    async with task_dataset_form(request, limits=limits) as form:
        data = await service.replace(grant, expected_revision, form, locale_of(request))
    no_store(response, by_language=False)
    return ok(data, request)
