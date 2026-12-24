"""The two task routes that take no task (spec 03-03 §成員管理, 07-01; api-contract.md).

Both only need the signed-in caller (``get_current_principal``): the caller accepting an
invitation is not a member yet, and the role summary names only the caller's own roles. No
permission cell applies. The acceptance is a write, so it is not on the CSRF allowlist and
reads its bounded body only after the caller is known; both answers are kept out of HTTP
caches and name no task.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request, Response

from app.core.auth import Principal, get_current_principal
from app.core.envelope import ok
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    json_body_schema,
    no_store,
    read_json_body,
)
from app.modules.task.schemas import (
    TaskInvitationAcceptanceCreate,
    TaskInvitationAcceptanceData,
    TaskRoleSummaryData,
)
from app.modules.task.service import (
    AcceptOutcome,
    TaskInvitationAcceptanceService,
    TaskRoleSummaryService,
    get_task_invitation_acceptance_service,
    get_task_role_summary_service,
)

__all__ = ["REQUEST_MODELS", "router"]

router = APIRouter()

Caller = Annotated[Principal, Depends(get_current_principal)]
Invitations = Annotated[
    TaskInvitationAcceptanceService, Depends(get_task_invitation_acceptance_service)
]
Summaries = Annotated[TaskRoleSummaryService, Depends(get_task_role_summary_service)]

REQUEST_MODELS: tuple[type[RequestModel], ...] = (TaskInvitationAcceptanceCreate,)
"""The request model the acceptance reads itself; registered as an OpenAPI component."""

_OK: dict[int | str, dict[str, Any]] = {
    200: {"headers": {"Cache-Control": NO_STORE_HEADER}},
    401: ERROR,
}


@router.post(
    "/task-invitation-acceptances",
    openapi_extra=json_body_schema(TaskInvitationAcceptanceCreate),
    responses={**_OK, 403: ERROR, 413: ERROR, 422: ERROR},
)
async def create_task_invitation_acceptance(
    request: Request, response: Response, principal: Caller, service: Invitations
) -> ApiResponse[TaskInvitationAcceptanceData]:
    """Accept a task invitation with the code from the mail's link.

    It is accepted only when the signed-in account's current Email is the invited one and
    the link still works: last sent less than 7 days ago, not replaced by a newer one, not
    taken back, and the task still open. The account then joins the task with the invited role.
    `linkInvalid` is true when the link no longer works and the account does not hold that role
    in the task. When both are false there is nothing to say. The answer never names the task or
    the reason.
    """
    acceptance = await read_json_body(request, TaskInvitationAcceptanceCreate)
    outcome = await service.accept(principal, acceptance.token)
    no_store(response, by_language=False)
    data = TaskInvitationAcceptanceData(
        accepted=outcome is AcceptOutcome.ACCEPTED,
        link_invalid=outcome is AcceptOutcome.LINK_INVALID,
    )
    return ok(data, request)


@router.get("/task-role-summary", responses=_OK)
async def get_task_role_summary(
    request: Request, response: Response, principal: Caller, service: Summaries
) -> ApiResponse[TaskRoleSummaryData]:
    """Return the task roles the signed-in account holds in any task that is not archived.

    Only the role names, each once: no task is named. A completed task counts; invited,
    disabled or removed memberships and archived tasks do not.
    """
    data = await service.summarize(principal)
    no_store(response, by_language=False)
    return ok(data, request)
