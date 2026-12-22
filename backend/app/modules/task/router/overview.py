"""The task overview route (spec 03-03 §概覽): ``getTaskOverview``.

It uses the task-layer ``task.detail.view`` cell, like the task detail. What only a project
leader gets is left out by the service from the grant's roles, never by the frontend.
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
from app.modules.task.schemas import TaskOverviewData
from app.modules.task.service import TaskOverviewService, get_task_overview_service

__all__ = ["router"]

router = APIRouter()

Overview = Annotated[TaskOverviewService, Depends(get_task_overview_service)]


@router.get(
    "/tasks/{taskId}/task-overview",
    responses={**headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}), 404: ERROR},
)
async def get_task_overview(
    request: Request, response: Response, _task_id: TaskId, grant: DetailGrant, service: Overview
) -> ApiResponse[TaskOverviewData]:
    """Return a task's cycles and dry-run rounds, its item counts and what comes next.

    Only callers who may view the task's details get it, in any task status. What is left of
    the work in progress and what can be published, with every condition and whether it is
    met, are returned to the task's project leaders only. Reading never moves the task on.
    The names of the output types follow the request's language. A task that does
    not exist, is archived or that the caller holds no role in is reported as not found.
    """
    data = await service.get(grant, locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)
