"""The lifecycle routes (spec 03-03 §任務的五個狀態與轉換).

Both use the task-layer ``task.detail.view`` cell with the step-4 condition
``TASK_LEADER_ONLY``. Neither declares a ``Body`` parameter, so the grant decides before the
bounded JSON body is read: a caller who may not act gets ``403`` whatever was sent.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.paths import API_V1_PREFIX
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    TaskId,
    json_body_schema,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import (
    TaskCycleClosureCreate,
    TaskCycleClosureData,
    TaskIaaRetryCreate,
    TaskIaaRetryData,
)
from app.modules.task.service import (
    TASK_LEADER_ONLY,
    TaskLifecycleService,
    get_task_lifecycle_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUIRE_LEADER = require_permission(
    PermissionKey.TASK_DETAIL_VIEW, task_id_param="taskId", conditions=(TASK_LEADER_ONLY,)
)
LeaderGrant = Annotated[AccessGrant, Depends(REQUIRE_LEADER)]
Lifecycle = Annotated[TaskLifecycleService, Depends(get_task_lifecycle_service)]

REQUEST_MODELS: tuple[type[RequestModel], ...] = (TaskCycleClosureCreate, TaskIaaRetryCreate)
"""The request models the routes read themselves; registered as OpenAPI components."""


def _created(description: str) -> dict[str, object]:
    """Return the ``responses`` entry of a ``201`` whose result is read in the overview."""
    return {
        "description": description,
        "headers": {
            "Cache-Control": NO_STORE_HEADER,
            "Location": {
                "description": "Where the task's cycles and rounds are read: its overview.",
                "schema": {"type": "string"},
            },
        },
    }


def _point_to_overview(response: Response, task_id: uuid.UUID) -> None:
    response.headers["Location"] = f"{API_V1_PREFIX}/tasks/{task_id}/task-overview"
    no_store(response, by_language=False)


@router.post(
    "/tasks/{taskId}/task-cycle-closures",
    status_code=201,
    openapi_extra=json_body_schema(TaskCycleClosureCreate),
    responses={
        201: _created("The task's cycle was closed."),
        **{code: ERROR for code in (400, 401, 403, 404, 409, 413, 422)},
    },
)
async def create_task_cycle_closure(
    request: Request, response: Response, task_id: TaskId, grant: LeaderGrant, service: Lifecycle
) -> ApiResponse[TaskCycleClosureData]:
    """Send a task back to draft, or mark it completed.

    Only the task's project leaders may do either. A task awaiting confirmation goes back to
    draft whatever its agreement is; nothing that was published or annotated is deleted. A
    task in its official run is completed when every condition is met; the ones that are not
    are reported at once. A cycle, a round or a status that is no longer the task's current
    one is a conflict, and so is the same request sent twice.
    """
    body = await read_json_body(request, TaskCycleClosureCreate)
    data = await service.close(grant, body)
    _point_to_overview(response, task_id)
    return ok(data, request)


@router.post(
    "/tasks/{taskId}/task-iaa-retries",
    status_code=201,
    openapi_extra=json_body_schema(TaskIaaRetryCreate),
    responses={
        201: _created("The round's agreement is to be computed again."),
        **{code: ERROR for code in (401, 403, 404, 409, 413, 422)},
    },
)
async def create_task_iaa_retry(
    request: Request, response: Response, task_id: TaskId, grant: LeaderGrant, service: Lifecycle
) -> ApiResponse[TaskIaaRetryData]:
    """Compute the agreement of a task's last ended round again.

    Only the task's project leaders may retry, and only a round whose computation failed.
    The task's status does not change. Another round, or one that has not failed, is a
    conflict. When the computing service cannot be reached the request still succeeds, says
    that nothing was queued, and the round has failed again.
    """
    body = await read_json_body(request, TaskIaaRetryCreate)
    data = await service.retry_iaa(grant, body)
    _point_to_overview(response, task_id)
    return ok(data, request)
