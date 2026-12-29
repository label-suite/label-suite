"""Routes of task member management (spec 03-03 §成員管理; api-contract.md).

Every route uses the task-layer ``task.members.manage`` cell of the caller's effective
roles in the task named by the path; only project leaders hold it. There is no status
condition: an open task's members change in any status. A path that is not a UUID, a task
that does not exist or is archived, and a caller without an effective role all get the same
``404``. The query, the body and the membership in the path are read only after the
grant, so a caller without the cell learns nothing from them; a membership ID that is not a
UUID is the same ``404`` as one that does not exist. The writes declare no ``Body``
parameter and read at most ``TASK_SETTINGS_REQUEST_MAX_BYTES`` of JSON. Every success is
kept out of HTTP caches; the two deletions answer ``204`` without a body.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Query, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.router.common import (
    ERROR,
    NO_STORE,
    NO_STORE_HEADER,
    TaskId,
    headers,
    json_body_schema,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import (
    AssignableRole,
    MemberListSort,
    TaskMemberData,
    TaskMemberInvitationCreate,
    TaskMemberOverviewData,
    TaskMemberSearchData,
    TaskMembershipCreate,
    TaskMembershipImpactData,
    TaskMembershipStatusUpdate,
)
from app.modules.task.schemas.members import DEFAULT_MEMBER_LIST_SORT
from app.modules.task.service import (
    TaskMemberInvitationService,
    TaskMemberService,
    get_task_member_invitation_service,
    get_task_member_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

REQUIRE_MANAGE = require_permission(PermissionKey.TASK_MEMBERS_MANAGE, task_id_param="taskId")
ManageGrant = Annotated[AccessGrant, Depends(REQUIRE_MANAGE)]
Members = Annotated[TaskMemberService, Depends(get_task_member_service)]
Invitations = Annotated[TaskMemberInvitationService, Depends(get_task_member_invitation_service)]

REQUEST_MODELS: tuple[type[RequestModel], ...] = (
    TaskMembershipCreate,
    TaskMembershipStatusUpdate,
    TaskMemberInvitationCreate,
)
"""The request models the member writes read themselves; registered as OpenAPI components."""

_READ_RESPONSES = {**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR, 422: ERROR}
_WRITE_RESPONSES: dict[int | str, dict[str, Any]] = {
    **headers(**{"Cache-Control": NO_STORE_HEADER}),
    **{code: ERROR for code in (404, 409, 413, 422)},
}
_DELETED: dict[int | str, dict[str, Any]] = {
    204: {"description": "Done; nothing to return.", "headers": {"Cache-Control": NO_STORE_HEADER}},
    **{code: ERROR for code in (401, 403, 404, 409)},
}
_MAILED: dict[int | str, dict[str, Any]] = {
    201: _WRITE_RESPONSES[200],
    **{code: ERROR for code in (401, 403, 404, 409, 503)},
}
MembershipId = Annotated[str, Path(alias="membershipId", description="The membership ID.")]
InvitationId = Annotated[str, Path(alias="invitationId", description="The invitation ID.")]


def membership_of(value: str) -> uuid.UUID:
    """Return a membership or invitation ID from the path; a non-UUID is not found."""
    try:
        return uuid.UUID(value)
    except ValueError:
        raise NotFoundError from None


@router.get("/tasks/{taskId}/task-member-overview", responses=_READ_RESPONSES)
async def get_task_member_overview(
    request: Request,
    response: Response,
    _task_id: TaskId,
    grant: ManageGrant,
    service: Members,
    sort: Annotated[
        MemberListSort, Query(description="The column to order by and its direction.")
    ] = DEFAULT_MEMBER_LIST_SORT,
    limit: Annotated[int, Query(ge=1, le=100, description="Members per page.")] = 20,
    offset: Annotated[int, Query(ge=0, description="Members to skip.")] = 0,
) -> ApiResponse[TaskMemberOverviewData]:
    """Return a task's member management tab in one read.

    Only callers who may manage the task's members get it. One page of the member list
    (memberships and pending invitations, project leaders first, then in the order asked
    for, by default who joined first), the review assignment counts, whether invitations
    can be sent, and the search limits. An invitation is ordered by its Email; a row without
    a value in the chosen column comes last in both directions.
    """
    data = await service.overview(grant, sort, limit, offset)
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


@router.post(
    "/tasks/{taskId}/task-memberships",
    status_code=201,
    openapi_extra=json_body_schema(TaskMembershipCreate),
    responses={**_WRITE_RESPONSES, 201: _WRITE_RESPONSES[200]},
)
async def create_task_membership(
    request: Request, response: Response, _task_id: TaskId, grant: ManageGrant, service: Members
) -> ApiResponse[TaskMemberData]:
    """Add a platform account to a task as an active reviewer or annotator.

    Only callers who may manage the task's members may add. The account must be active
    and not already hold that role in the task; another role does not count. A pending
    invitation of the same Email for that role is settled by it.
    """
    create = await read_json_body(request, TaskMembershipCreate)
    data = await service.add(grant, create)
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    "/tasks/{taskId}/task-membership-statuses/{membershipId}",
    openapi_extra=json_body_schema(TaskMembershipStatusUpdate),
    responses=_WRITE_RESPONSES,
)
async def update_task_membership_status(
    request: Request,
    response: Response,
    _task_id: TaskId,
    membership_id: MembershipId,
    grant: ManageGrant,
    service: Members,
) -> ApiResponse[TaskMemberData]:
    """Disable or enable one of a task's memberships.

    Only callers who may manage the task's members may change it, and only that one row:
    the person's other roles in the task stay. The last active project leader cannot be
    disabled. Disabling hands the member's open work back; enabling takes none back.
    """
    target = membership_of(membership_id)
    update = await read_json_body(request, TaskMembershipStatusUpdate)
    data = await service.set_status(grant, target, update.status)
    no_store(response, by_language=False)
    return ok(data, request)


@router.delete(
    "/tasks/{taskId}/task-memberships/{membershipId}",
    status_code=204,
    response_class=Response,
    responses=_DELETED,
)
async def delete_task_membership(
    _task_id: TaskId, membership_id: MembershipId, grant: ManageGrant, service: Members
) -> Response:
    """Remove one of a task's memberships.

    Only callers who may manage the task's members may remove, and only that one row. The
    last active project leader cannot be removed. A removed reviewer leaves the review
    roster; joining again starts without it.
    """
    await service.remove(grant, membership_of(membership_id))
    return Response(status_code=204, headers={"Cache-Control": NO_STORE})


@router.get("/tasks/{taskId}/task-membership-impacts/{membershipId}", responses=_READ_RESPONSES)
async def get_task_membership_impact(
    request: Request,
    response: Response,
    _task_id: TaskId,
    membership_id: MembershipId,
    grant: ManageGrant,
    service: Members,
) -> ApiResponse[TaskMembershipImpactData]:
    """Report what disabling or removing one membership would leave, without changing it.

    The member's open work, and whether too few annotators or no reviewer outside the
    arbiters would remain.
    """
    data = await service.impact(grant, membership_of(membership_id))
    no_store(response, by_language=False)
    return ok(data, request)


@router.post(
    "/tasks/{taskId}/task-member-invitations",
    status_code=201,
    openapi_extra=json_body_schema(TaskMemberInvitationCreate),
    responses={
        **_WRITE_RESPONSES,
        201: _WRITE_RESPONSES[200],
        400: ERROR,
        503: ERROR,
    },
)
async def create_task_member_invitation(
    request: Request,
    response: Response,
    _task_id: TaskId,
    grant: ManageGrant,
    service: Invitations,
) -> ApiResponse[TaskMemberData]:
    """Invite an Email to a task as a reviewer or annotator by mail.

    Only callers who may manage the task's members may invite, and only where the platform
    can send mail. The mail carries the task's name, the role and a link to sign in; the
    invitation is recorded only once the mail went out. An Email already invited for that
    role, or whose account holds it, is refused.
    """
    create = await read_json_body(request, TaskMemberInvitationCreate)
    data = await service.invite(grant, create)
    no_store(response, by_language=False)
    return ok(data, request)


@router.post(
    "/tasks/{taskId}/task-member-invitations/{invitationId}/task-member-invitation-mails",
    status_code=201,
    responses=_MAILED,
)
async def create_task_member_invitation_mail(
    request: Request,
    response: Response,
    _task_id: TaskId,
    invitation_id: InvitationId,
    grant: ManageGrant,
    service: Invitations,
) -> ApiResponse[TaskMemberData]:
    """Send an invitation of a task again, to the same Email with a new link.

    Only callers who may manage the task's members may send it, and only where the platform can
    send mail. It takes no body. The new link is valid for 7 days and every earlier one stops
    working at once; when the mail does not go out, nothing changes. An invitation already
    accepted or removed is reported as not found. The link is never in the response. May take
    up to about 10 seconds.
    """
    data = await service.resend(grant, membership_of(invitation_id))
    no_store(response, by_language=False)
    return ok(data, request)


@router.delete(
    "/tasks/{taskId}/task-member-invitations/{invitationId}",
    status_code=204,
    response_class=Response,
    responses=_DELETED,
)
async def delete_task_member_invitation(
    _task_id: TaskId, invitation_id: InvitationId, grant: ManageGrant, service: Members
) -> Response:
    """Remove a pending invitation of a task; its link stops working.

    Only callers who may manage the task's members may remove it. An invitation already
    accepted or removed is reported as not found.
    """
    await service.remove_invitation(grant, membership_of(invitation_id))
    return Response(status_code=204, headers={"Cache-Control": NO_STORE})
