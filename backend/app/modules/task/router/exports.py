"""Downloading the file of an export (spec 03-03 §匯出; api-contract.md getTaskExportFile).

Everything about the export is decided in the service, before the first byte. The router
authorises the caller, and hands the service a way to do it once more when the file is ready.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal, get_current_principal
from app.core.authz import AccessGrant, get_authorizer, require_permission
from app.core.authz_paths import path_task_id
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey
from app.modules.task.router.common import ERROR, TaskId
from app.modules.task.router.file_response import FILE_RESPONSES, PrivateFileResponse
from app.modules.task.service import (
    TaskExportDownloadService,
    get_task_export_download_service,
)

__all__ = ["router"]

router = APIRouter()

_BLOCK = 256 * 1024
_CLIENT_LEFT = 499
"""Nobody receives it: the client left while the download waited. It shows in the access log."""

REQUIRE_EXPORT = require_permission(PermissionKey.DATASET_EXPORT, task_id_param="taskId")
Db = Annotated[AsyncSession, Depends(get_db)]
Downloads = Annotated[TaskExportDownloadService, Depends(get_task_export_download_service)]


async def export_access(
    request: Request,
    principal: Annotated[Principal, Depends(get_current_principal)],
    db: Db,
    service: Downloads,
) -> AccessGrant:
    """Return the grant of a caller who may export the data of the task now.

    Every refusal is the shared authorisation's own, but for the leader of an archived task: he
    is told why, instead of "not found". Only a grant of the shared authorisation lets anybody
    through.

    Raises:
        AppError: The refusal.
    """
    try:
        return await REQUIRE_EXPORT(request, principal, db)
    except NotFoundError as not_found:
        refusal = await service.archived_refusal(
            principal,
            path_task_id(request, "taskId"),
            str(request.path_params["exportId"]),
            lambda: get_authorizer(request).task_cells(PermissionKey.DATASET_EXPORT, db),
        )
        raise refusal or not_found from None


ExportGrant = Annotated[AccessGrant, Depends(export_access)]


@router.get(
    "/tasks/{taskId}/task-export-files/{exportId}",
    response_class=StreamingResponse,
    responses={**FILE_RESPONSES, 409: ERROR},
)
async def get_task_export_file(
    request: Request,
    _task_id: TaskId,
    export_id: Annotated[str, Path(alias="exportId", description="The export.")],
    grant: ExportGrant,
    db: Db,
    service: Downloads,
) -> Response:
    """Download the file of one export, exactly as it was exported.

    Only project leaders whose role may export the data may download, whoever exported it, and
    this is checked again at every download and once more before the first byte. The file never
    changes: filters and later work have no effect on it. It can be downloaded for 30 days.
    After that, and when the export was revoked, its source was deleted, it is not finished, it
    failed or the file does not pass verification, the answer is a conflict with a code of its
    own. An export that does not exist, is of another task or is a year old is not found.
    """

    async def authorize_again() -> AccessGrant:
        principal = await get_current_principal(request, db)
        return await export_access(request, principal, db, service)

    async def still_wanted() -> bool:
        return not await request.is_disconnected()

    file = await service.open(grant, export_id, still_wanted, authorize_again)
    if file is None:
        return Response(status_code=_CLIENT_LEFT)
    return PrivateFileResponse(
        file.stream,
        file_name=file.file_name,
        media_type="application/octet-stream",
        byte_size=file.byte_size,
        block_size=_BLOCK,
    )
