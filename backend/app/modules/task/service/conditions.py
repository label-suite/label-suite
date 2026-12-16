"""Step-4 conditions of the task module (security-agent-rules S3; task-settings-edit D3).

``TaskDraftCondition`` is "only a draft may be written": it implements
``core.authz.AccessCondition`` and runs after the task-layer cell has passed, so a caller
without the cell never learns the task's status from it. It reads the open task's stored
status with ``TaskRepository.find_for_archive`` over the request's session and only reads.
``TASK_DRAFT_ONLY`` is the instance routes pass to ``require_permission(conditions=)``.
"""

from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessContext, ConditionKind
from app.core.errors import NotFoundError
from app.modules.task.errors import TaskNotDraftError
from app.modules.task.repository import TaskRepository

__all__ = ["TASK_DRAFT_ONLY", "TaskDraftCondition"]


@dataclass(frozen=True)
class TaskDraftCondition:
    """The task of a task-scoped operation must be an open draft."""

    kind: ConditionKind = "task_state"

    async def check(self, context: AccessContext, db: AsyncSession) -> None:
        """Return when the task is an open draft; otherwise raise.

        Args:
            context: The step-4 input; its ``task_id`` names the task.
            db: The request's session; only read.

        Raises:
            ValueError: The context is not task-scoped (a route wiring error).
            NotFoundError: The task does not exist or is archived.
            TaskNotDraftError: The task is open but no longer a draft.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        if context.task_id is None:
            raise ValueError("TaskDraftCondition needs a task-scoped operation")
        task = await TaskRepository(db).find_for_archive(context.task_id)
        if task is None:
            raise NotFoundError
        if task.status != "draft":
            raise TaskNotDraftError


TASK_DRAFT_ONLY = TaskDraftCondition()
"""The condition instance write routes of the task settings declare."""
