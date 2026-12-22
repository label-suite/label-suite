"""Moving a draft task to the archive (spec 03-01 §刪除任務; task-list design 決策 2).

``TaskArchiveService.archive`` first locks the task with the lock member changes and publishing
use, which for a platform member also asks for an effective project-leader membership once the
lock is held, and then archives it in one conditional ``UPDATE`` when it is a draft. So a leader
removed while the request waited archives nothing. Only when one of the two changed no row does
it read again to tell why, in a fixed order: no such open task
(``404``); a platform member without any effective role (the same ``404``, clarification
D13); a role but not project leader (``403``); not a draft (``409``). A system
administrator is decided by the system role alone. The service owns the transaction: it
commits the archive and rolls back on any failure. Nothing is audited (clarification D10).
"""

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.db import get_db
from app.modules.task.errors import TaskDeleteForbiddenError, TaskNotDraftError
from app.modules.task.repository import TaskMemberWriteRepository, TaskRepository
from app.modules.task.service.memberships import TaskRoleReader
from app.modules.task.service.refusal import explain_refusal

__all__ = ["TaskArchiveService", "get_task_archive_service"]

_DRAFT = frozenset({"draft"})
"""The statuses an archive accepts."""


class TaskArchiveService:
    """Archives draft tasks; commits its own transaction.

    Args:
        db: The request's session; written and committed.
        roles: Reads the caller's effective task roles when the archive did not apply.
        tasks: Writes and reads the task; built over ``db`` when omitted.
        locks: Locks the task for the caller; built over ``db`` when omitted.
    """

    def __init__(
        self,
        db: AsyncSession,
        *,
        roles: TaskRoleReader,
        tasks: TaskRepository | None = None,
        locks: TaskMemberWriteRepository | None = None,
    ) -> None:
        self._db = db
        self._roles = roles
        self._tasks = tasks or TaskRepository(db)
        self._locks = locks or TaskMemberWriteRepository(db)

    async def archive(self, principal: Principal, task_id: uuid.UUID, now: datetime) -> None:
        """Move the draft task to the archive, recording ``principal`` and ``now``.

        Args:
            principal: The authorized caller; a system administrator may archive any
                draft, a platform member only one they are an effective project leader of.
            task_id: The task.
            now: The archive time, also the task's ``updated_at``.

        Raises:
            NotFoundError: The task does not exist or is archived, or a platform member
                holds no effective role in it.
            TaskDeleteForbiddenError: A platform member holds a role in the task but is
                not its project leader, whatever its status.
            TaskNotDraftError: The caller may delete the task but it is not a draft; a
                task that became a draft again between the two statements is reported
                the same way, and a retry archives it.
            Exception: Whatever the database raises, after a rollback, unchanged.
        """
        admin = principal.role == "super_admin"
        try:
            leader = None if admin else principal.user_id
            if await self._locks.lock_task(
                task_id, leader, now
            ) and await self._tasks.archive_draft(task_id, principal.user_id, now):
                await self._db.commit()
                return
            await self._refusal(principal, task_id, admin=admin)
        except BaseException:
            await self._db.rollback()
            raise

    async def _refusal(self, principal: Principal, task_id: uuid.UUID, *, admin: bool) -> None:
        """Raise the error that explains why the conditional archive changed no row.

        A task that is a draft again by now is reported as not a draft, as before.
        """
        await explain_refusal(
            self._db,
            self._roles,
            principal,
            task_id,
            allowed=_DRAFT,
            refusal=TaskNotDraftError,
            forbidden=TaskDeleteForbiddenError,
            stale=TaskNotDraftError,
            check_roles=not admin,
        )


def get_task_archive_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TaskArchiveService:
    """FastAPI dependency: a ``TaskArchiveService`` over the request's session."""
    return TaskArchiveService(db, roles=TaskRoleReader())
