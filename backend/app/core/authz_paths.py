"""Reading the task and the acting role of a task-scoped operation from its path.

Both authorization dependencies, ``authz.require_permission`` and
``authz_acting.require_acting_permission``, read them here: never from the query or the body.
"""

from uuid import UUID

from fastapi import Request

from app.core.errors import NotFoundError
from app.core.permissions import TASK_ROLES, TaskRole

__all__ = ["path_task_id", "path_task_role"]


def _path_value(request: Request, name: str) -> str:
    if name not in request.path_params:
        raise RuntimeError(f"path parameter {name!r} is not in the route")
    return str(request.path_params[name])


def path_task_id(request: Request, name: str) -> UUID:
    """Return the task ID in the path parameter ``name``.

    Raises:
        NotFoundError: The value is not a UUID.
        RuntimeError: The route has no such parameter; a wiring error.
    """
    try:
        return UUID(_path_value(request, name))
    except ValueError:
        raise NotFoundError from None


def path_task_role(request: Request, name: str) -> TaskRole:
    """Return the task role in the path parameter ``name``.

    Raises:
        NotFoundError: The value is not a task role.
        RuntimeError: The route has no such parameter; a wiring error.
    """
    value = _path_value(request, name)
    role = next((role for role in TASK_ROLES if role == value), None)
    if role is None:
        raise NotFoundError
    return role
