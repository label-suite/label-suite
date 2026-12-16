"""Task-settings routes (spec 03-03 §調整任務設定; api-contract.md).

The reads ``getTaskSettingsDetail`` and ``getTaskSettingsOptions`` use the task-layer
``task.detail.view`` cell of the caller's effective roles in the task named by the path;
the options never look at ``task.create``. A path that is not a UUID, a task that does not
exist or is archived, and a caller without an effective role all get the same ``404``.
Every success is kept out of HTTP caches; the options also vary by language.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.envelope import ok
from app.core.schemas import ApiResponse
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    DetailGrant,
    TaskId,
    headers,
    locale_of,
    no_store,
)
from app.modules.task.schemas import TaskCreationOptionsData, TaskSettingsDetailData
from app.modules.task.service import (
    TaskCreationService,
    TaskSettingsService,
    get_task_creation_service,
    get_task_settings_service,
)

__all__ = ["router"]

router = APIRouter()

Settings = Annotated[TaskSettingsService, Depends(get_task_settings_service)]
Creation = Annotated[TaskCreationService, Depends(get_task_creation_service)]


@router.get(
    "/tasks/{taskId}/task-settings-detail",
    responses={**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR},
)
async def get_task_settings_detail(
    request: Request, response: Response, _task_id: TaskId, grant: DetailGrant, service: Settings
) -> ApiResponse[TaskSettingsDetailData]:
    """Return a task's basic info and label settings as stored, with their revision.

    Only callers who may view the task's details get them; project leaders and reviewers
    get the same fields. A save sends the revision back. A task that does not exist, is
    archived or that the caller holds no role in is reported as not found.
    """
    data = await service.detail(grant)
    no_store(response, by_language=False)
    return ok(data, request)


@router.get(
    "/tasks/{taskId}/task-settings-options",
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}),
        404: ERROR,
    },
)
async def get_task_settings_options(
    request: Request, response: Response, _task_id: TaskId, _grant: DetailGrant, service: Creation
) -> ApiResponse[TaskCreationOptionsData]:
    """Return what a task's settings offer, named in the request's language.

    The same options the New Task page offers, for callers who may view the task's
    details, whether or not they may create tasks.
    """
    data = service.options(locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)
