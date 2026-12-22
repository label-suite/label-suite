"""Lifecycle schemas of the task module (schemas layer; api-contract §createTaskCycleClosure).

Both requests name the cycle and the round the caller saw, so a stale page never moves the
task. Only their shape is checked here (``422``); the reason's length and the conditions are
rules (``400``). The responses are an explicit allowlist (security-agent-rules S4) of numbers,
states and a time: no reason, count, agreement value, failure code or job (Hard Rule 6).
"""

from typing import Literal

from pydantic import StrictInt, StrictStr

from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.task.statuses import TaskStatus

__all__ = [
    "CycleCloseReason",
    "TaskCycleClosureCreate",
    "TaskCycleClosureData",
    "TaskIaaRetryCreate",
    "TaskIaaRetryData",
]

CycleCloseReason = Literal["returned_to_draft", "completed"]
"""How a cycle ends: the task goes back to draft, or its official run is finished."""


class TaskCycleClosureCreate(RequestModel):
    """Closing the task's current cycle; every field is required.

    Attributes:
        kind: Send the task back to draft, or mark it completed.
        cycle_no: The task's current cycle as the caller last read it.
        round_no: The latest round of that cycle as the caller last read it.
        reason: Why the task goes back to draft; an empty text when none is given, and
            always when completing.
    """

    kind: CycleCloseReason
    cycle_no: StrictInt
    round_no: StrictInt
    reason: StrictStr


class TaskCycleClosureData(ResponseModel):
    """What closing a cycle did.

    Attributes:
        kind: Which of the two was done.
        cycle_no: The cycle that was closed.
        status: The task's new status.
        closed_at: When the cycle was closed (UTC).
    """

    kind: CycleCloseReason
    cycle_no: int
    status: TaskStatus
    closed_at: Timestamp


class TaskIaaRetryCreate(RequestModel):
    """Computing a round's agreement again; every field is required.

    Attributes:
        cycle_no: The cycle of the round.
        round_no: The round, which must be the last one that ended.
    """

    cycle_no: StrictInt
    round_no: StrictInt


class TaskIaaRetryData(ResponseModel):
    """What a retry did.

    Attributes:
        cycle_no: The cycle of the round.
        round_no: The round.
        queued: Whether the computation was handed over; ``False`` when the computing
            service could not be reached and the round has failed again.
    """

    cycle_no: int
    round_no: int
    queued: bool
