"""Why a conditional task write changed no row (task-members-settings design D3).

Every conditional task write (archive, the settings saves, the member changes) matches
no row for one of a few reasons. ``explain_refusal`` reads the open task and the caller's
effective roles again over the same session and raises the error for the first reason
that holds, in a fixed order: the task does not exist or is archived (``404``); the caller
holds no effective role in it (the same ``404``, so it stays hidden); the caller holds a
role but not the one the write needs, by default project leader (``403``); the task's
status is outside the write's allowed set (the write's status error); otherwise the row
changed since the caller read it.
It only reads and never commits or rolls back; the calling service owns the transaction.
"""

import uuid
from collections.abc import Collection
from typing import NoReturn

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.authz import PermissionDeniedError
from app.core.errors import AppError, NotFoundError
from app.core.permissions import TaskRole
from app.modules.task.errors import TaskSettingsConflictError
from app.modules.task.repository import TaskRepository
from app.modules.task.service.memberships import TaskRoleReader

__all__ = ["explain_refusal"]


async def explain_refusal(
    db: AsyncSession,
    roles: TaskRoleReader,
    principal: Principal,
    task_id: uuid.UUID,
    *,
    allowed: Collection[str],
    refusal: type[AppError],
    forbidden: type[AppError] = PermissionDeniedError,
    stale: type[AppError] = TaskSettingsConflictError,
    check_roles: bool = True,
    role: TaskRole = "project_leader",
) -> NoReturn:
    """Raise the error that explains why the conditional write on ``task_id`` changed no row.

    Args:
        db: The session the write ran in; only read.
        roles: Reads the caller's effective task roles.
        principal: The caller.
        task_id: The task the write targeted.
        allowed: The task statuses the write accepts.
        refusal: Raised when the task's status is outside ``allowed``.
        forbidden: Raised when the caller holds a role in the task but not ``role``.
        stale: Raised when every other check passes: the row changed since it was read.
        check_roles: ``False`` skips the role read, for a caller decided by the system
            role alone.
        role: The task role the write needs.

    Raises:
        NotFoundError: The task does not exist or is archived, or the caller holds no
            effective role in it.
        AppError: ``forbidden``, ``refusal`` or ``stale``, by the order above.
        sqlalchemy.exc.SQLAlchemyError: A read failed; passed on unchanged.
    """
    task = await TaskRepository(db).find_for_archive(task_id)
    if task is None:
        raise NotFoundError
    if check_roles:
        held = await roles.active_roles(db, task_id, principal.user_id)
        if not held:
            raise NotFoundError
        if role not in held:
            raise forbidden
    if task.status not in allowed:
        raise refusal
    raise stale
