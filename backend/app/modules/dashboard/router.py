"""Routes of the dashboard module (api-contract §getDashboardEntryAccess).

The router only turns HTTP into a service call and wraps the result in the envelope.
Handler docstrings become the published operation descriptions, so they stay free of
internal names.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ErrorResponse
from app.modules.dashboard.schemas import DashboardEntryAccessData
from app.modules.dashboard.service import DashboardService, get_dashboard_service

__all__ = ["router"]

router = APIRouter()

_ERROR: dict[str, object] = {"model": ErrorResponse}
REQUIRE_VIEW = require_permission(PermissionKey.DASHBOARD_VIEW)


@router.get(
    "/dashboard-entry-access",
    responses={
        200: {
            "headers": {
                "Cache-Control": {
                    "description": "The caller's permissions must not be stored by HTTP caches.",
                    "schema": {"type": "string"},
                },
            },
        },
        401: _ERROR,
        403: _ERROR,
    },
)
async def get_dashboard_entry_access(
    request: Request,
    response: Response,
    grant: Annotated[AccessGrant, Depends(REQUIRE_VIEW)],
    service: Annotated[DashboardService, Depends(get_dashboard_service)],
) -> ApiResponse[DashboardEntryAccessData]:
    """Report whether the caller may create tasks and view the task list.

    Only the caller's own two permissions are returned, each as a boolean; a permission
    that is switched off is reported as false and does not refuse the request.
    """
    data = await service.entry_access(grant.principal.role)
    response.headers["Cache-Control"] = "private, no-store"
    return ok(data, request)
