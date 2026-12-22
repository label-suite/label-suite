"""The values a closing action is made of (system-design §收尾動作與完成檢查).

A closing action is one that can be the last thing a run waits for: submitting a review,
settling a dispute, handling an exception, excluding a slot. Each hands its own write to
``ClosingActionRunner.run`` and gets a ``LockedRun`` for it.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from app.core.auth import Principal
from app.core.errors import AppError
from app.core.permissions import TaskRole
from app.modules.task.work_states import RunType

__all__ = ["ClosingAction", "LockedRun", "Replayed"]


@dataclass(frozen=True, slots=True)
class ClosingAction:
    """Who closes something in which run.

    Attributes:
        task_id: The task.
        run_id: The run the action changes.
        principal: The caller.
        task_role: The task role the caller acts in; it must still be effective.
        stale: The error for an action whose run is not in progress any more, or that lost
            against a concurrent write.
    """

    task_id: uuid.UUID
    run_id: uuid.UUID
    principal: Principal
    task_role: TaskRole
    stale: type[AppError]


@dataclass(frozen=True, slots=True)
class LockedRun:
    """Proof that the task is locked and the run is in progress.

    Only ``ClosingActionRunner`` makes one (``tests/lint/test_closing_actions.py``), and it is
    only valid while the write it was given to runs: never keep it or use it on another
    session. A repository method that stores a closing result takes it as its first parameter,
    so nobody can call the method without the lock.

    Attributes:
        task_id: The task.
        run_id: The run in progress.
        run_type: The stage it belongs to.
        membership_id: The caller's membership in the role the action is done in.
        now: The time of the action, for every row it writes.
    """

    task_id: uuid.UUID
    run_id: uuid.UUID
    run_type: RunType
    membership_id: uuid.UUID
    now: datetime


@dataclass(frozen=True, slots=True)
class Replayed[T]:
    """The same action had already been done.

    Attributes:
        value: What it answered then; plain values, because the transaction ends before they
            are returned.
    """

    value: T
