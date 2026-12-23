"""Authorizing an operation that is done as one task role (annotation-list-shell design D2).

A person can hold several roles in a task. Such an operation names the one it is done as in its
path, and only that role counts: ``require_acting_permission`` picks the role's own permission
key and lets ``Authorizer`` decide with it, so no other role of the caller opens anything.

It also keeps "not found" ahead of "forbidden". A refused cell would tell the caller that the
task can be seen, so the operation's visibility is checked before the ``403`` goes out.
"""

from collections.abc import Awaitable, Callable, Mapping

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal, get_current_principal
from app.core.authz import PermissionDeniedError, get_authorizer
from app.core.authz_paths import path_task_id, path_task_role
from app.core.authz_types import AccessCondition, AccessContext, AccessGrant
from app.core.db import get_db
from app.core.errors import NotFoundError
from app.core.permissions import PermissionKey, TaskRole

__all__ = ["require_acting_permission"]


def require_acting_permission(
    keys: Mapping[TaskRole, PermissionKey],
    *,
    task_id_param: str,
    acting_role_param: str,
    visible: AccessCondition,
) -> Callable[..., Awaitable[AccessGrant]]:
    """Build the FastAPI dependency of an operation whose key depends on the acting role.

    Use it as ``grant: AccessGrant = Depends(require_acting_permission(...))``. An operation
    that writes adds its own conditions on the grant with ``Authorizer.check_conditions``.

    Args:
        keys: The permission key of each role the operation can be done as; copied here.
        task_id_param: The path parameter holding the task ID.
        acting_role_param: The path parameter holding the acting role.
        visible: Says whether the task can be seen by raising ``NotFoundError`` or not; its
            only refusal. It runs whether the cell is on or off.

    Returns:
        The dependency; it returns the grant, whose ``effective_roles`` is the acting role alone.

    Raises:
        ValueError: ``keys`` is empty.

    The dependency raises ``NotFoundError`` for a path value it cannot convert, a role without a
    key or one the caller does not hold in the task, all before it reads the matrix, and for a
    task that cannot be seen; ``PermissionDeniedError`` when the role's cell is off;
    ``RuntimeError`` for a missing provider, reader or path parameter. Whatever else ``visible``
    raises is a fault and goes up unchanged.
    """
    if not keys:
        raise ValueError("an operation needs at least one acting role")
    declared = dict(keys)

    async def dependency(
        request: Request,
        principal: Principal = Depends(get_current_principal),  # noqa: B008 - FastAPI dependency
        db: AsyncSession = Depends(get_db),  # noqa: B008 - FastAPI dependency
    ) -> AccessGrant:
        authorizer = get_authorizer(request)
        task_id = path_task_id(request, task_id_param)
        role = path_task_role(request, acting_role_param)
        key = declared.get(role)
        if key is None:
            raise NotFoundError
        try:
            return await authorizer.authorize(
                principal, key, db, task_id=task_id, acting_role=role, conditions=(visible,)
            )
        except PermissionDeniedError:
            await visible.check(
                AccessContext(
                    principal=principal,
                    key=key,
                    task_id=task_id,
                    effective_roles=frozenset({role}),
                    acting_role=role,
                ),
                db,
            )
            raise

    return dependency
