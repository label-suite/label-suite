"""Routes of task member management (spec 03-03 §成員管理; api-contract.md).

Every route uses the task-layer ``task.members.manage`` cell of the caller's effective
roles in the task named by the path; only project leaders hold it. There is no status
condition: an open task's members change in any status. A path that is not a UUID, a task
that does not exist or is archived, and a caller without an effective role all get the same
``404``. The query of a read is checked only after the grant, so a caller without the cell
learns nothing from it. Every success is kept out of HTTP caches.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.router.common import ERROR, NO_STORE_HEADER, TaskId, headers, no_store
from app.modules.task.schemas import (
    AssignableRole,
    TaskMemberOverviewData,
    TaskMemberSearchData,
)
from app.modules.task.service import TaskMemberService, get_task_member_service

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUIRE_MANAGE = require_permission(PermissionKey.TASK_MEMBERS_MANAGE, task_id_param="taskId")
ManageGrant = Annotated[AccessGrant, Depends(REQUIRE_MANAGE)]
Members = Annotated[TaskMemberService, Depends(get_task_member_service)]

REQUEST_MODELS: tuple[type[RequestModel], ...] = ()
"""The request models the member writes read themselves; registered as OpenAPI components."""

_READ_RESPONSES = {**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR, 422: ERROR}


@router.get("/tasks/{taskId}/task-member-overview", responses=_READ_RESPONSES)
async def get_task_member_overview(
    request: Request,
    response: Response,
    _task_id: TaskId,
    grant: ManageGrant,
    service: Members,
    limit: Annotated[int, Query(ge=1, le=100, description="Members per page.")] = 20,
    offset: Annotated[int, Query(ge=0, description="Members to skip.")] = 0,
) -> ApiResponse[TaskMemberOverviewData]:
    """Return a task's member management tab in one read.

    Only callers who may manage the task's members get it. One page of the member list
    (memberships and pending invitations, project leaders first, then by when they
    joined), the review assignment counts, whether invitations can be sent, and the
    search limits.
    """
    data = await service.overview(grant, limit, offset)
    no_store(response, by_language=False)
    return ok(data, request)


@router.get("/tasks/{taskId}/task-member-search", responses=_READ_RESPONSES)
async def get_task_member_search(
    request: Request,
    response: Response,
    _task_id: TaskId,
    grant: ManageGrant,
    service: Members,
    keyword: Annotated[str, Query(max_length=100, description="Part of a name or Email.")],
    task_role: Annotated[AssignableRole, Query(alias="taskRole", description="The role.")],
) -> ApiResponse[TaskMemberSearchData]:
    """Search the platform's active accounts to add to a task with one role.

    Only callers who may manage the task's members may search. A keyword under two
    characters finds nothing; at most twenty accounts come back, never one already
    holding that role in the task.
    """
    data = await service.search(grant, keyword, task_role)
    no_store(response, by_language=False)
    return ok(data, request)
