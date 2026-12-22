"""The dataset lineage route (spec 05-03): ``getTaskDatasetLineage``.

It is served by the task module because only the task knows which version it is bound to. It
uses the task-layer ``dataset.ingestion.view`` cell, which no role but the project leader's
can ever hold.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse
from app.modules.task.router.common import ERROR, NO_STORE_HEADER, TaskId, headers, no_store
from app.modules.task.schemas import TaskDatasetLineageData
from app.modules.task.service import (
    TaskDatasetLineageService,
    get_task_dataset_lineage_service,
)

__all__ = ["router"]

router = APIRouter()

REQUIRE_INGESTION = require_permission(PermissionKey.DATASET_INGESTION_VIEW, task_id_param="taskId")
IngestionGrant = Annotated[AccessGrant, Depends(REQUIRE_INGESTION)]
Lineage = Annotated[TaskDatasetLineageService, Depends(get_task_dataset_lineage_service)]


@router.get(
    "/tasks/{taskId}/task-dataset-lineage",
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER}),
        **{code: ERROR for code in (401, 403, 404)},
    },
)
async def get_task_dataset_lineage(
    request: Request, response: Response, _task_id: TaskId, grant: IngestionGrant, service: Lineage
) -> ApiResponse[TaskDatasetLineageData]:
    """Return which dataset version a task uses and the source files it came from.

    Only the task's project leaders get it, in any task status, and only for the version the
    task is bound to now; ``version`` is null for a task without a dataset. Neither digest
    can be used to tell whether two tasks have the same content. A task that does not exist,
    is archived or that the caller holds no role in is reported as not found.
    """
    data = await service.get(grant)
    no_store(response, by_language=False)
    return ok(data, request)
