"""Step-4 conditions of the task module (security-agent-rules S3; task-members-settings D2).

``TaskStatusCondition`` is "only these task statuses may be written": it implements
``core.authz.AccessCondition`` and runs after the task-layer cell has passed, so a caller
without the cell never learns the task's status from it. It reads the open task's stored
status with ``TaskRepository.find_for_archive`` over the request's session and only reads.
Routes pass its instances to ``require_permission(conditions=)``: ``TASK_DRAFT_ONLY`` for
the writes that only a draft accepts, ``TASK_GUIDELINE_WRITABLE`` for the guideline, which
stays editable while the task waits for IAA confirmation.

``TASK_LEADER_ONLY`` is "only the task's project leader": publishing uses it because the
cell that advances a task is registered but not enabled. It decides on the roles step 3
checked and reads nothing; the write that follows checks again that the caller still leads
the task (trial-rounds system-design §權限檢查點).

``TASK_PUBLISHED`` is "the task was published at least once": before that an annotator or a
reviewer finds nothing, so it is "not found" like a task that does not exist, and
``require_acting_permission`` asks it before it answers "forbidden" (annotation-list-shell).
"""

from dataclasses import dataclass, field

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessContext, ConditionKind, PermissionDeniedError
from app.core.errors import AppError, NotFoundError
from app.modules.task.errors import TaskGuidelineLockedError, TaskNotDraftError
from app.modules.task.repository import AnnotationTaskRepository, TaskRepository
from app.modules.task.statuses import TaskStatus

__all__ = [
    "TASK_DRAFT_ONLY",
    "TASK_GUIDELINE_WRITABLE",
    "TASK_LEADER_ONLY",
    "TASK_PUBLISHED",
    "TaskLeaderCondition",
    "TaskPublishedCondition",
    "TaskStatusCondition",
]


@dataclass(frozen=True)
class TaskStatusCondition:
    """The task of a task-scoped operation must be open and in one of ``allowed``.

    Attributes:
        allowed: The task statuses the operation accepts.
        refusal: Raised when the open task's status is outside ``allowed``.
        kind: Always ``task_state``.
    """

    allowed: frozenset[TaskStatus]
    refusal: type[AppError]
    kind: ConditionKind = field(default="task_state")

    async def check(self, context: AccessContext, db: AsyncSession) -> None:
        """Return when the task is open and its status is allowed; otherwise raise.

        Args:
            context: The step-4 input; its ``task_id`` names the task.
            db: The request's session; only read.

        Raises:
            ValueError: The context is not task-scoped (a route wiring error).
            NotFoundError: The task does not exist or is archived.
            AppError: ``refusal``, when the open task's status is not allowed.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        if context.task_id is None:
            raise ValueError("TaskStatusCondition needs a task-scoped operation")
        task = await TaskRepository(db).find_for_archive(context.task_id)
        if task is None:
            raise NotFoundError
        if task.status not in self.allowed:
            raise self.refusal


@dataclass(frozen=True)
class TaskLeaderCondition:
    """The caller must lead the task of a task-scoped operation.

    Attributes:
        kind: Always ``task_ownership``.
    """

    kind: ConditionKind = field(default="task_ownership")

    async def check(self, context: AccessContext, db: AsyncSession) -> None:
        """Return when the caller's checked roles include project leader; otherwise raise.

        Args:
            context: The step-4 input; its ``effective_roles`` decide.
            db: The request's session; not used.

        Raises:
            ValueError: The context is not task-scoped (a route wiring error).
            PermissionDeniedError: The caller holds a role in the task but does not lead it.
        """
        if context.task_id is None:
            raise ValueError("TaskLeaderCondition needs a task-scoped operation")
        if "project_leader" not in context.effective_roles:
            raise PermissionDeniedError


@dataclass(frozen=True)
class TaskPublishedCondition:
    """The task of a task-scoped operation must have been published at least once.

    Attributes:
        kind: Always ``task_state``.
    """

    kind: ConditionKind = field(default="task_state")

    async def check(self, context: AccessContext, db: AsyncSession) -> None:
        """Return when the task has any run; otherwise raise.

        Args:
            context: The step-4 input; its ``task_id`` names the task.
            db: The request's session; only read.

        Raises:
            ValueError: The context is not task-scoped (a route wiring error).
            NotFoundError: The task was never published.
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        if context.task_id is None:
            raise ValueError("TaskPublishedCondition needs a task-scoped operation")
        if not await AnnotationTaskRepository(db).is_published(context.task_id):
            raise NotFoundError


TASK_DRAFT_ONLY = TaskStatusCondition(frozenset({"draft"}), TaskNotDraftError)
"""Only a draft: the basic info, label settings, sampling and review roster writes."""

TASK_GUIDELINE_WRITABLE = TaskStatusCondition(
    frozenset({"draft", "waiting_iaa_confirmation"}), TaskGuidelineLockedError
)
"""A draft or a task waiting for IAA confirmation: the guideline write."""

TASK_LEADER_ONLY = TaskLeaderCondition()
"""Only the task's project leader, whatever the task's status: publishing."""

TASK_PUBLISHED = TaskPublishedCondition()
"""Published at least once, also when it is a draft again: whatever annotators and reviewers do."""
