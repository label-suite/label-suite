"""Authorization probe routes that exist only in tests (authz-steps-3-4 design D8, D9).

No production endpoint declares a permission yet, so the integration tests reach
``require_permission`` through these routes. ``tests/probe.py`` includes
``add_authz_probes(probe_router)``, so the harness mounts them under the same
``/api/v1`` parent router and the parity test sees them as probe paths.

For every whitelisted key there are three routes, so a test picks any key in any scope:

- ``system_path(key)``: a platform-scope operation (no task).
- ``task_path(key, task_id)``: a task-scoped operation; the handler declares
  ``taskId: UUID``, so a malformed ID would be a ``422`` if authorization ran later.
- ``acting_path(key, task_id, role)``: a task-scoped operation with an acting role.

Further routes carry a key outside the whitelist (one platform-scope, one task-scoped),
declared step-4 conditions, and two routes that read ground truth behind the barrier: one
needs ``task.detail.view``, the other ``annotation.annotate``, so an annotator reaches
step 4 with a key inside his PRD ceiling. The condition doubles are
module-level so a test can read their ``calls``; a test that does clears them first.
Every success returns only ``{"granted": true}``.

``acting_work_path(task_id, role)`` has a key per acting role, the way the annotation list does
(#773), and shows no task that is in ``ACTING_VISIBLE.hidden``.

``task_cells_path(key, task_ids)`` reports one task-layer key for a page of tasks the way a
task list will (task-layer-authz design D13): it reads the caller's effective roles with
``TaskRoleReader().active_roles_by_task``, then the cells with ``Authorizer.task_cells``,
and answers one boolean per task, in the order asked; a failed read fails the request.
"""

from collections.abc import Sequence
from typing import Annotated, cast
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Query, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal, get_current_principal
from app.core.authz import (
    AccessCondition,
    AccessGrant,
    Authorizer,
    ConditionKind,
    GroundTruthBarrier,
    get_authorizer,
    require_permission,
)
from app.core.authz_acting import require_acting_permission
from app.core.db import get_db
from app.core.envelope import ok
from app.core.errors import AppError, NotFoundError
from app.core.permissions import PermissionKey
from app.core.schemas import ApiResponse, ResponseModel
from app.modules.task.service import TaskRoleReader
from tests.support.authz import HidingCondition, PassingCondition, RefusingCondition

__all__ = [
    "ACTING_VISIBLE",
    "ANNOTATE_ANSWER_PATH",
    "ANSWER_PATH",
    "EDIT_HIDDEN_CONDITION",
    "PASSING_CONDITIONS",
    "REFUSING_CONDITIONS",
    "UNKNOWN_KEY",
    "UNKNOWN_TASK_KEY",
    "ProbeTaskStateError",
    "acting_path",
    "acting_work_path",
    "add_authz_probes",
    "annotate_answer_path",
    "answer_path",
    "conditions_path",
    "edit_hidden_path",
    "passing_path",
    "system_path",
    "task_cells_path",
    "task_path",
    "unknown_key_path",
    "unknown_task_key_path",
]

UNKNOWN_KEY = "admin.unknown.view"
"""A value outside the whitelist; production code cannot spell it (design D2)."""

UNKNOWN_TASK_KEY = "task.unknown.view"
"""A task-looking value outside the whitelist, declared on a task-scoped route."""

PREFIX = "/authz-probe"
ANSWER_PATH = PREFIX + "/tasks/{taskId}/ground-truth"
ANNOTATE_ANSWER_PATH = PREFIX + "/tasks/{taskId}/annotate-ground-truth"


class ProbeTaskStateError(AppError):
    """A test-only ``409``: what a task-state condition raises for a visible task."""

    status_code = 409
    code = "PROBE_TASK_STATE_CONFLICT"
    message_key = "common.internal_error"


class GrantData(ResponseModel):
    """The probe's success payload; never the grant itself."""

    granted: bool


class TaskCellsData(ResponseModel):
    """The report probe's payload: one boolean per task asked, in order, nothing else."""

    allowed: list[bool]


TASK_CELLS_PATH = PREFIX + "/task-cells"


def task_cells_path(key: str, task_ids: Sequence[object]) -> str:
    """Return the path of the report probe for ``key`` over ``task_ids``, in order."""
    query = "&".join([f"key={key}", *(f"taskId={task_id}" for task_id in task_ids)])
    return f"/api/v1{TASK_CELLS_PATH}?{query}"


async def _task_cells_probe(
    request: Request,
    key: Annotated[str, Query()],
    task_ids: Annotated[list[UUID], Query(alias="taskId")],
    principal: Annotated[Principal, Depends(get_current_principal)],
    db: Annotated[AsyncSession, Depends(get_db)],
    authorizer: Annotated[Authorizer, Depends(get_authorizer)],
) -> ApiResponse[TaskCellsData]:
    roles = await TaskRoleReader().active_roles_by_task(db, task_ids, principal.user_id)
    cells = await authorizer.task_cells(cast(PermissionKey, key), db)
    return ok(TaskCellsData(allowed=[cells.allows(roles[task]) for task in task_ids]), request)


def _slug(key: str) -> str:
    return key.replace(".", "-").replace("_", "-")


def system_path(key: str) -> str:
    """Return the API path of the platform-scope probe for ``key``."""
    return f"/api/v1{PREFIX}/system-{_slug(key)}"


def task_path(key: str, task_id: object) -> str:
    """Return the API path of the task-scoped probe for ``key`` in ``task_id``."""
    return f"/api/v1{PREFIX}/tasks/{task_id}/task-{_slug(key)}"


def acting_path(key: str, task_id: object, role: str) -> str:
    """Return the API path of the task-scoped probe for ``key`` acting as ``role``."""
    return f"/api/v1{PREFIX}/tasks/{task_id}/roles/{role}/acting-{_slug(key)}"


def acting_work_path(task_id: object, role: str) -> str:
    """Return the path of the probe with a key per acting role."""
    return f"/api/v1{PREFIX}/tasks/{task_id}/roles/{role}/work"


def unknown_key_path() -> str:
    """Return the API path of the platform-scope probe that declares ``UNKNOWN_KEY``."""
    return system_path(UNKNOWN_KEY)


def unknown_task_key_path(task_id: object) -> str:
    """Return the API path of the task-scoped probe that declares ``UNKNOWN_TASK_KEY``."""
    return task_path(UNKNOWN_TASK_KEY, task_id)


def conditions_path(kind: str, task_id: object) -> str:
    """Return the path of the ``task.detail.view`` probe whose ``kind`` condition refuses."""
    return f"/api/v1{PREFIX}/tasks/{task_id}/refusing-{_slug(kind)}"


def passing_path(task_id: object) -> str:
    """Return the path of the ``task.detail.view`` probe with two passing conditions."""
    return f"/api/v1{PREFIX}/tasks/{task_id}/passing-conditions"


def edit_hidden_path(task_id: object) -> str:
    """Return the path of the ``task.detail.edit`` probe with a refusing ownership condition."""
    return f"/api/v1{PREFIX}/tasks/{task_id}/edit-hidden"


def answer_path(task_id: object) -> str:
    """Return the path of the ``task.detail.view`` probe that reads ground truth."""
    return "/api/v1" + ANSWER_PATH.replace("{taskId}", str(task_id))


def annotate_answer_path(task_id: object) -> str:
    """Return the path of the ``annotation.annotate`` probe that reads ground truth."""
    return "/api/v1" + ANNOTATE_ANSWER_PATH.replace("{taskId}", str(task_id))


REFUSING_CONDITIONS: dict[ConditionKind, RefusingCondition] = {
    "task_ownership": RefusingCondition("task_ownership", NotFoundError),
    "task_state": RefusingCondition("task_state", ProbeTaskStateError),
    "assignment": RefusingCondition("assignment", NotFoundError),
    "reviewer_identity": RefusingCondition("reviewer_identity", NotFoundError),
    "dataset_visibility": RefusingCondition("dataset_visibility", NotFoundError),
    "acting_role": RefusingCondition("acting_role", NotFoundError),
}
"""One refusing condition per kind except ``answer_isolation`` (the real barrier)."""

PASSING_CONDITIONS = (PassingCondition("task_ownership"), PassingCondition("task_state"))
EDIT_HIDDEN_CONDITION = RefusingCondition("task_ownership", NotFoundError)
"""Declared by the ``task.detail.edit`` probe; must not run when the cell is off."""


ACTING_VISIBLE = HidingCondition("task_state")
"""What ``acting_work_path`` shows; a test hides a task by adding it."""


def _add_system_probe(router: APIRouter, path: str, key: PermissionKey) -> None:
    dependency = require_permission(key)

    async def probe(
        request: Request, grant: Annotated[AccessGrant, Depends(dependency)]
    ) -> ApiResponse[GrantData]:
        del grant
        return ok(GrantData(granted=True), request)

    router.add_api_route(path, probe, methods=["GET"])


def _add_task_probe(
    router: APIRouter,
    path: str,
    key: PermissionKey,
    *,
    acting: bool = False,
    conditions: Sequence[AccessCondition] = (),
) -> None:
    dependency = require_permission(
        key,
        task_id_param="taskId",
        acting_role_param="actingRole" if acting else None,
        conditions=conditions,
    )

    async def probe(
        request: Request,
        task_id: Annotated[UUID, Path(alias="taskId")],
        grant: Annotated[AccessGrant, Depends(dependency)],
    ) -> ApiResponse[GrantData]:
        del task_id, grant
        return ok(GrantData(granted=True), request)

    router.add_api_route(path, probe, methods=["GET"])


def _add_acting_work_probe(router: APIRouter) -> None:
    dependency = require_acting_permission(
        {
            "annotator": PermissionKey.ANNOTATION_ANNOTATE,
            "reviewer": PermissionKey.ANNOTATION_REVIEW,
        },
        task_id_param="taskId",
        acting_role_param="actingRole",
        visible=ACTING_VISIBLE,
    )

    async def probe(
        request: Request, grant: Annotated[AccessGrant, Depends(dependency)]
    ) -> ApiResponse[GrantData]:
        del grant
        return ok(GrantData(granted=True), request)

    path = f"{PREFIX}/tasks/{{taskId}}/roles/{{actingRole}}/work"
    router.add_api_route(path, probe, methods=["GET"])


def add_authz_probes(router: APIRouter) -> None:
    """Add every authorization probe route to ``router``.

    The routes are added to ``router`` itself rather than included as a sub-router:
    FastAPI 0.165 keeps an included router as one lazy entry in ``router.routes``, so
    ``test_harness_parity.probe_paths()`` would not see the probe paths.
    """
    for key in PermissionKey:
        slug = _slug(key)
        _add_system_probe(router, f"{PREFIX}/system-{slug}", key)
        _add_task_probe(router, f"{PREFIX}/tasks/{{taskId}}/task-{slug}", key)
        _add_task_probe(
            router,
            f"{PREFIX}/tasks/{{taskId}}/roles/{{actingRole}}/acting-{slug}",
            key,
            acting=True,
        )
    _add_acting_work_probe(router)
    # Deliberately outside the type: the authorizer must still refuse it (S3).
    _add_system_probe(
        router, f"{PREFIX}/system-{_slug(UNKNOWN_KEY)}", cast(PermissionKey, UNKNOWN_KEY)
    )
    _add_task_probe(
        router,
        f"{PREFIX}/tasks/{{taskId}}/task-{_slug(UNKNOWN_TASK_KEY)}",
        cast(PermissionKey, UNKNOWN_TASK_KEY),
    )
    view = PermissionKey.TASK_DETAIL_VIEW
    for kind, condition in REFUSING_CONDITIONS.items():
        _add_task_probe(
            router,
            f"{PREFIX}/tasks/{{taskId}}/refusing-{_slug(kind)}",
            view,
            conditions=[condition],
        )
    _add_task_probe(
        router, f"{PREFIX}/tasks/{{taskId}}/passing-conditions", view, conditions=PASSING_CONDITIONS
    )
    _add_task_probe(
        router,
        f"{PREFIX}/tasks/{{taskId}}/edit-hidden",
        PermissionKey.TASK_DETAIL_EDIT,
        conditions=[EDIT_HIDDEN_CONDITION],
    )
    _add_task_probe(router, ANSWER_PATH, view, conditions=[GroundTruthBarrier()])
    router.add_api_route(TASK_CELLS_PATH, _task_cells_probe, methods=["GET"])
    _add_task_probe(
        router,
        ANNOTATE_ANSWER_PATH,
        PermissionKey.ANNOTATION_ANNOTATE,
        conditions=[GroundTruthBarrier()],
    )
