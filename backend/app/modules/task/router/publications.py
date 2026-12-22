"""The publication route (spec 03-03 §試標回合與修訂紀錄): ``createTaskPublication``.

It uses the task-layer ``task.detail.view`` cell with the step-4 condition
``TASK_LEADER_ONLY``. The route declares no ``Body`` or header parameter, so FastAPI reads
neither: the grant decides first, then the ``Idempotency-Key``, and only then the bounded
JSON body. A caller who may not publish therefore gets ``403`` whatever was sent.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.paths import API_V1_PREFIX
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.router.common import (
    ERROR,
    IDEMPOTENCY_KEY_HEADER,
    NO_STORE_HEADER,
    TaskId,
    idempotency_key,
    json_body_schema,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import TaskPublicationCreate, TaskPublicationData, TaskRevisionNotes
from app.modules.task.service import (
    TASK_LEADER_ONLY,
    TaskPublicationService,
    get_task_publication_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUIRE_LEADER = require_permission(
    PermissionKey.TASK_DETAIL_VIEW, task_id_param="taskId", conditions=(TASK_LEADER_ONLY,)
)
LeaderGrant = Annotated[AccessGrant, Depends(REQUIRE_LEADER)]
Publishing = Annotated[TaskPublicationService, Depends(get_task_publication_service)]

REQUEST_MODELS: tuple[type[RequestModel], ...] = (TaskRevisionNotes, TaskPublicationCreate)
"""The request models the route reads itself; registered as OpenAPI components."""

_KEY_PARAMETER: dict[str, object] = {
    "name": IDEMPOTENCY_KEY_HEADER,
    "in": "header",
    "required": True,
    "description": "The same UUID for every send of one publication.",
    "schema": {"type": "string", "format": "uuid"},
}
_CREATED: dict[str, object] = {
    "description": "The round or the official run was published.",
    "headers": {
        "Cache-Control": NO_STORE_HEADER,
        "Location": {
            "description": "Where the task's rounds are read: its overview.",
            "schema": {"type": "string"},
        },
    },
}
_REPLAYED: dict[str, object] = {
    "model": ApiResponse[TaskPublicationData],
    "description": "A repeat of an earlier publication; nothing new was written.",
    "headers": {"Cache-Control": NO_STORE_HEADER},
}


@router.post(
    "/tasks/{taskId}/task-publications",
    status_code=201,
    openapi_extra={
        "parameters": [_KEY_PARAMETER],
        **json_body_schema(TaskPublicationCreate),
    },
    responses={
        201: _CREATED,
        200: _REPLAYED,
        **{code: ERROR for code in (400, 401, 403, 404, 409, 413, 422)},
    },
)
async def create_task_publication(
    request: Request, response: Response, task_id: TaskId, grant: LeaderGrant, service: Publishing
) -> ApiResponse[TaskPublicationData]:
    """Publish a task's next dry-run round, or start its official run.

    Only the task's project leaders may publish. Everything is published or nothing is:
    the drawn items, their assignments and the task's new status. Every condition that is
    not met is reported at once. Sending the same request again under the same key returns
    what it published without writing anything; other content under the same key is a
    conflict, and so is a cycle or a latest round that is no longer the task's current one.
    """
    key = idempotency_key(request)
    body = await read_json_body(request, TaskPublicationCreate)
    outcome = await service.publish(grant, key, body)
    if outcome.replayed:
        response.status_code = 200
    else:
        response.headers["Location"] = f"{API_V1_PREFIX}/tasks/{task_id}/task-overview"
    no_store(response, by_language=False)
    return ok(outcome.data, request)
