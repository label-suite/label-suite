"""The annotation workspace's reads (spec 04-02).

They are ``getAnnotationWorkspace``, ``listAnnotationWorkspaceItems`` and
``getAnnotationWorkspaceItem``. All of them go through ``WorkspaceGrant``, which lets in the
annotators of a published task and comes before any parameter is validated. No parameter says
whose items are read or which round: they are always the caller's own of the latest run. An item
that is not the caller's is answered like a task that cannot be seen, whatever its ID looks
like, so the IDs are taken as text and no malformed one is a ``422``.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query, Request, Response

from app.core.envelope import ok
from app.core.schemas import ApiResponse, PaginatedResponse
from app.modules.task.router.common import (
    ERROR,
    NO_STORE_HEADER,
    VARY_HEADER,
    Limit,
    Offset,
    RunTypeQuery,
    TaskId,
    WorkspaceGrant,
    headers,
    locale_of,
    no_store,
)
from app.modules.task.schemas import (
    AnnotationWorkspaceData,
    AnnotationWorkspaceItemContentData,
    AnnotationWorkspaceItemData,
)
from app.modules.task.service import AnnotationWorkspaceService, get_annotation_workspace_service

__all__ = ["ActingRolePath", "router"]

router = APIRouter()

Workspace = Annotated[AnnotationWorkspaceService, Depends(get_annotation_workspace_service)]
ActingRolePath = Annotated[
    Literal["annotator"], Path(alias="actingRole", description="The caller's task role to act in.")
]

_BY_LANGUAGE = headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER})
_REFUSALS: dict[int | str, dict[str, object]] = {404: ERROR, 422: ERROR}


@router.get(
    "/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace",
    responses={**_BY_LANGUAGE, **_REFUSALS},
)
async def get_annotation_workspace(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    grant: WorkspaceGrant,
    service: Workspace,
    run_type: RunTypeQuery,
    wanted: Annotated[
        str | None,
        Query(alias="datasetItemId", description="The item to open; any value is accepted."),
    ] = None,
) -> ApiResponse[AnnotationWorkspaceData]:
    """Return the frame of the workspace: the caller's own progress, instructions and item.

    The item to open is the one asked for when it is the caller's own, otherwise the first of
    the caller's items; nothing says that it was replaced. Without any item the counts are 0,
    the instructions are empty and there is no item to open. Each output type comes with the
    settings needed to answer it; when any of them is incomplete there is no output type at all,
    and nothing says what is missing. The names of the output types follow the request's
    language. A task that cannot be seen is reported as not found.
    """
    data = await service.open(grant, run_type, wanted, locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)


@router.get(
    "/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items",
    responses={**_BY_LANGUAGE, **_REFUSALS},
)
async def list_annotation_workspace_items(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    grant: WorkspaceGrant,
    service: Workspace,
    run_type: RunTypeQuery,
    limit: Limit = 20,
    offset: Offset = 0,
) -> ApiResponse[PaginatedResponse[AnnotationWorkspaceItemData]]:
    """List the caller's own items with a summary, in the stage's list order.

    The position counts the caller's own items from 1. There is no filter and no other order.
    Counts in a summary follow the request's language. A task that cannot be seen is reported as
    not found.
    """
    page = await service.items(grant, run_type, limit, offset, locale_of(request))
    no_store(response, by_language=True)
    return ok(page, request)


@router.get(
    "/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace-items/{datasetItemId}",
    responses={**headers(**{"Cache-Control": NO_STORE_HEADER}), **_REFUSALS},
)
async def get_annotation_workspace_item(
    request: Request,
    response: Response,
    _task_id: TaskId,
    _acting_role: ActingRolePath,
    item_id: Annotated[str, Path(alias="datasetItemId", description="The item's ID.")],
    grant: WorkspaceGrant,
    service: Workspace,
    run_type: RunTypeQuery,
) -> ApiResponse[AnnotationWorkspaceItemContentData]:
    """Return one of the caller's own items in full, with the caller's own answer to it.

    Every item of a run has the same inputs and references in the same order, as text; one
    without a value is empty. The prefills are the dataset's own values and are for the same
    output types in every item of a run; nothing says why an output type has none. The answer is
    what the caller wrote last, as it is stored, with the revision the next write has to send;
    before the first one it has no content but a revision. An
    item that is not the caller's own in this stage and a task that cannot be seen are both
    reported as not found.
    """
    data = await service.item(grant, run_type, item_id)
    no_store(response, by_language=False)
    return ok(data, request)
