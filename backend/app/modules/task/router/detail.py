"""The task detail route (spec 03-03): ``getTask``.

It uses the task-layer ``task.detail.view`` cell of the caller's effective roles in the
task named by the path. A path that is not a UUID, a task that does not exist or is
archived, and a caller without an effective role all get the same ``404``.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.envelope import ok
from app.core.schemas import ApiResponse
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    DetailGrant,
    TaskId,
    headers,
    no_store,
)
from app.modules.task.schemas import TaskDetailData
from app.modules.task.service import TaskDetailService, get_task_detail_service

__all__ = ["router"]

router = APIRouter()

Detail = Annotated[TaskDetailService, Depends(get_task_detail_service)]


@router.get(
    "/tasks/{taskId}",
    responses={**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR},
)
async def get_task(
    request: Request, response: Response, _task_id: TaskId, grant: DetailGrant, service: Detail
) -> ApiResponse[TaskDetailData]:
    """Return a task's name, status and annotation stage, and what the caller may do in it.

    Only callers who hold a role in the task get it, and only the caller's own roles and
    permissions are returned. A task that does not exist, is archived or that the caller
    holds no role in is reported as not found; the decision is made on every call.
    """
    data = await service.get(grant)
    no_store(response, by_language=False)
    return ok(data, request)
