"""Moving a task to its next status (PRD §共用狀態機; system-design §狀態紀錄).

``StatusChangeWriter.move`` is the one place a transition is written: it changes the status
only from the one the caller decided on, and adds exactly one ``task.status_changed`` record
in the same transaction. Which transitions there are and when is up to its callers; publishing
is the first, the ones of #1147 add their reason codes to the audit registry.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.modules.task.repository import PublicationRepository
from app.modules.task.statuses import TaskStatus, as_task_status

__all__ = ["STATUS_CHANGED", "StatusChange", "StatusChangeWriter", "TaskStatusMovedError"]

STATUS_CHANGED = "task.status_changed"
"""The audit action of every status change."""


class TaskStatusMovedError(Exception):
    """The task is no longer in the status the change starts from; the caller rolls back.

    A caller that locked the task and read its status under the lock never sees it, so it is
    a server fault there, not a refusal.
    """


@dataclass(frozen=True)
class StatusChange:
    """One transition.

    Attributes:
        before: The status the task must be in.
        after: The status it moves to.
        reason_code: What moved it; a code registered for ``task.status_changed``.
        cycle_id: The publication cycle the task points at afterwards; ``None`` for a draft.
    """

    before: TaskStatus
    after: TaskStatus
    reason_code: str
    cycle_id: uuid.UUID | None


class StatusChangeWriter:
    """Writes transitions in the caller's transaction; never commits.

    Args:
        db: The caller's session.
        recorder: Writes the record; one bound to the change's time when omitted.
    """

    def __init__(self, db: AsyncSession, *, recorder: AuditRecorder | None = None) -> None:
        self._db = db
        self._recorder = recorder
        self._tasks = PublicationRepository(db)

    async def move(
        self, task_id: uuid.UUID, change: StatusChange, actor: AuditActor, now: datetime
    ) -> None:
        """Move the task and record it once.

        Args:
            task_id: The task.
            change: The transition.
            actor: Who moved it, or the system.
            now: The time of the change, for the task and the record.

        Raises:
            ValueError: ``change.after`` is not a task status, or (``AuditEntryError``) the
                reason code is not registered; a server fault, the caller rolls back.
            TaskStatusMovedError: The task is not in ``change.before``; nothing was written.
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        after = as_task_status(change.after)
        moved = await self._tasks.move_status(
            task_id, before=change.before, after=after, cycle_id=change.cycle_id, now=now
        )
        if not moved:
            raise TaskStatusMovedError
        recorder = self._recorder or AuditRecorder(clock=lambda: now)
        recorder.record(
            self._db,
            AuditEntry(
                action=STATUS_CHANGED,
                target_type="task",
                target_id=str(task_id),
                actor=actor,
                task_id=task_id,
                before={"status": change.before},
                after={"status": after},
                details={"reason_code": change.reason_code},
            ),
        )
