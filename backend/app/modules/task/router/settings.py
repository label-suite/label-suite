"""Task-settings routes (spec 03-03 §調整任務設定; api-contract.md).

The reads ``getTaskSettingsDetail`` and ``getTaskSettingsOptions`` use the task-layer
``task.detail.view`` cell of the caller's effective roles in the task named by the path;
the options never look at ``task.create``. The writes use ``task.detail.edit`` with the
step-4 condition ``TASK_DRAFT_ONLY``. A path that is not a UUID, a task that does not exist
or is archived, and a caller without an effective role all get the same ``404``.

The writes declare no ``Body`` parameter, so FastAPI never reads their bodies: the grant
and its draft condition decide first, and only then does ``_read_body`` read at most
``TASK_SETTINGS_REQUEST_MAX_BYTES`` (``413`` beyond) and validate the request model
(``422``, naming only declared fields and containers, never a key the caller made up).
A caller without the edit cell therefore gets ``403`` whatever the body holds
(design D2). The request models are registered as components and referred to from
``openapi_extra``. Every success is kept out of HTTP caches; the options also vary by
language.
"""

from collections.abc import Sequence
from types import UnionType
from typing import Annotated, Any, Union, get_args, get_origin

from fastapi import APIRouter, Depends, Request, Response
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ValidationError

from app.core.authz import AccessGrant, require_permission
from app.core.envelope import ok
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, RequestModel
from app.modules.task.creation_form import bounded_chunks, declared_size
from app.modules.task.errors import TaskSettingsRequestTooLargeError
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
from app.modules.task.schemas import (
    TASK_SETTINGS_REQUEST_MAX_BYTES,
    TaskBasicInfoDraft,
    TaskBasicInfoImpactData,
    TaskBasicInfoUpdate,
    TaskCreationOptionsData,
    TaskLabelConfigUpdate,
    TaskSettingsDetailData,
)
from app.modules.task.service import (
    TASK_DRAFT_ONLY,
    TaskCreationService,
    TaskSettingsService,
    TaskSettingsUpdateService,
    get_task_creation_service,
    get_task_settings_service,
    get_task_settings_update_service,
)

__all__ = ["REQUEST_MODELS", "declared_loc", "router"]

router = APIRouter()

REQUIRE_EDIT = require_permission(
    PermissionKey.TASK_DETAIL_EDIT, task_id_param="taskId", conditions=(TASK_DRAFT_ONLY,)
)
EditGrant = Annotated[AccessGrant, Depends(REQUIRE_EDIT)]
Settings = Annotated[TaskSettingsService, Depends(get_task_settings_service)]
Creation = Annotated[TaskCreationService, Depends(get_task_creation_service)]
Updating = Annotated[TaskSettingsUpdateService, Depends(get_task_settings_update_service)]

REQUEST_MODELS: tuple[type[RequestModel], ...] = (
    TaskBasicInfoDraft,
    TaskBasicInfoUpdate,
    TaskLabelConfigUpdate,
)
"""The request models the writes read themselves; registered as OpenAPI components."""

_WRITE_RESPONSES: dict[int | str, dict[str, Any]] = {
    **headers(**{"Cache-Control": NO_STORE_HEADER}),
    **{code: ERROR for code in (400, 404, 409, 413, 422)},
}


def _json_body(model: type[RequestModel]) -> dict[str, object]:
    """``openapi_extra`` naming ``model``'s component as the required JSON body."""
    schema = {"$ref": f"#/components/schemas/{model.__name__}"}
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema}}}}


def _declared(annotation: object) -> object:
    """Return ``annotation`` without ``Annotated`` metadata and without ``None`` in a union."""
    while get_origin(annotation) is Annotated:
        annotation = get_args(annotation)[0]
    if get_origin(annotation) in (Union, UnionType):
        rest = [arg for arg in get_args(annotation) if arg is not type(None)]
        if len(rest) == 1:
            return _declared(rest[0])
    return annotation


def declared_loc(model: type[BaseModel], loc: Sequence[int | str]) -> tuple[int | str, ...]:
    """Return the part of a validation error's ``loc`` that names only declared places.

    The path follows ``model``'s declared fields (by alias), nested models and list
    indices, and stops at the first step that is not one of them: an undeclared field, or
    a key of a map such as ``fieldRoles`` or ``config``. A name the caller made up is
    therefore never echoed; the error names the declared container instead (design D8).
    """
    kept: list[int | str] = []
    current: object = model
    for step in loc:
        if isinstance(current, type) and issubclass(current, BaseModel):
            fields = {f.alias or name: f for name, f in current.model_fields.items()}
            if not isinstance(step, str) or step not in fields:
                break
            current = _declared(fields[step].annotation)
        elif get_origin(current) is list and isinstance(step, int):
            current = _declared(get_args(current)[0])
        else:
            break
        kept.append(step)
    return tuple(kept)


async def _read_body[M: RequestModel](request: Request, model: type[M]) -> M:
    """Read at most ``TASK_SETTINGS_REQUEST_MAX_BYTES`` and validate them as ``model``.

    Raises:
        TaskSettingsRequestTooLargeError: The declared or read body is over the limit.
        fastapi.exceptions.RequestValidationError: The body is not JSON or does not
            match ``model``; the problems name paths and codes, never the values sent.
    """
    limit = TASK_SETTINGS_REQUEST_MAX_BYTES
    declared_size(request, limit, too_large=TaskSettingsRequestTooLargeError)
    body = bytearray()
    async for chunk in bounded_chunks(request, limit, too_large=TaskSettingsRequestTooLargeError):
        body.extend(chunk)
    try:
        return model.model_validate_json(bytes(body))
    except ValidationError as exc:
        raise RequestValidationError(
            [
                {
                    "loc": ("body", *declared_loc(model, error["loc"])),
                    "msg": error["msg"],
                    "type": error["type"],
                }
                for error in exc.errors()
            ]
        ) from None


@router.get(
    "/tasks/{taskId}/task-settings-detail",
    responses={**headers(**{"Cache-Control": NO_STORE_HEADER}), 404: ERROR},
)
async def get_task_settings_detail(
    request: Request, response: Response, _task_id: TaskId, grant: DetailGrant, service: Settings
) -> ApiResponse[TaskSettingsDetailData]:
    """Return a task's basic info and label settings as stored, with their revision.

    Only callers who may view the task's details get them; project leaders and reviewers
    get the same fields. A save sends the revision back. A task that does not exist, is
    archived or that the caller holds no role in is reported as not found.
    """
    data = await service.detail(grant)
    no_store(response, by_language=False)
    return ok(data, request)


@router.get(
    "/tasks/{taskId}/task-settings-options",
    responses={
        **headers(**{"Cache-Control": NO_STORE_HEADER, "Vary": VARY_HEADER}),
        404: ERROR,
    },
)
async def get_task_settings_options(
    request: Request, response: Response, _task_id: TaskId, _grant: DetailGrant, service: Creation
) -> ApiResponse[TaskCreationOptionsData]:
    """Return what a task's settings offer, named in the request's language.

    The same options the New Task page offers, for callers who may view the task's
    details, whether or not they may create tasks.
    """
    data = service.options(locale_of(request))
    no_store(response, by_language=True)
    return ok(data, request)


@router.post(
    "/tasks/{taskId}/task-basic-info-impacts",
    openapi_extra=_json_body(TaskBasicInfoDraft),
    responses=_WRITE_RESPONSES,
)
async def create_task_basic_info_impact(
    request: Request, response: Response, _task_id: TaskId, grant: EditGrant, service: Updating
) -> ApiResponse[TaskBasicInfoImpactData]:
    """Report what saving a draft task's basic info would reset, without saving it.

    The same callers, task status, revision and checks as saving the basic info apply.
    Each setting that would change is listed with its current value and the value after
    the save; nothing is listed when only the name, column roles or thread columns change.
    """
    draft = await _read_body(request, TaskBasicInfoDraft)
    data = await service.impact(grant, draft, locale_of(request))
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    "/tasks/{taskId}/task-basic-info",
    openapi_extra=_json_body(TaskBasicInfoUpdate),
    responses=_WRITE_RESPONSES,
)
async def update_task_basic_info(
    request: Request, response: Response, _task_id: TaskId, grant: EditGrant, service: Updating
) -> ApiResponse[TaskSettingsDetailData]:
    """Save a draft task's basic info: its name, choices, column roles and thread columns.

    Only callers who may edit the task's settings may save, and only while the task is a
    draft. The whole section is saved at once. A new choice of categories, input type or
    output types reshapes the label settings and may reset other settings, which needs
    the caller's confirmation. The revision last read must be sent back. Nothing is saved
    when any check fails.
    """
    update = await _read_body(request, TaskBasicInfoUpdate)
    data = await service.update_basic_info(grant, update, locale_of(request))
    no_store(response, by_language=False)
    return ok(data, request)


@router.put(
    "/tasks/{taskId}/task-label-config",
    openapi_extra=_json_body(TaskLabelConfigUpdate),
    responses=_WRITE_RESPONSES,
)
async def update_task_label_config(
    request: Request, response: Response, _task_id: TaskId, grant: EditGrant, service: Updating
) -> ApiResponse[TaskSettingsDetailData]:
    """Save a draft task's label settings: the whole configuration and its file name.

    Only callers who may edit the task's settings may save, and only while the task is a
    draft. The configuration must match the task's chosen input and output types; the
    choices and other settings stay as they are. The revision last read must be sent back:
    a save after another one is refused. Nothing is saved when any check fails.
    """
    update = await _read_body(request, TaskLabelConfigUpdate)
    data = await service.update_label_config(grant, update)
    no_store(response, by_language=False)
    return ok(data, request)
