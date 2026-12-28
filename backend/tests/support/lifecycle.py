"""Sending the three lifecycle actions of a task (spec task-lifecycle; #1147).

``ACTIONS`` holds each action as a sender with a body that is well formed for the first round
of the first cycle, so a test can go through all three. ``cycle_state``
reads what an action may change and ``kept_rows`` everything it must not. The texts are
plainly made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from functools import partial
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewUnit,
    Submission,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from tests.support.browser import Browser
from tests.support.publications import status_records

__all__ = [
    "ACTIONS",
    "RETRY",
    "CycleState",
    "Send",
    "closure",
    "closure_path",
    "cycle_state",
    "kept_rows",
    "retry_path",
    "send_closure",
    "send_retry",
]

RETRY: Mapping[str, Any] = {"cycleNo": 1, "roundNo": 1}
"""The body that retries the computation of R1 of the first cycle."""


def closure_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskCycleClosure``."""
    return f"/api/v1/tasks/{task_id}/task-cycle-closures"


def retry_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskIaaRetry``."""
    return f"/api/v1/tasks/{task_id}/task-iaa-retries"


def closure(
    kind: str = "returned_to_draft", *, cycle: int = 1, latest: int = 1, reason: str = ""
) -> dict[str, Any]:
    """Return the body that closes cycle ``cycle`` while its latest round is ``latest``."""
    return {"kind": kind, "cycleNo": cycle, "roundNo": latest, "reason": reason}


async def send_closure(
    browser: Browser, task_id: uuid.UUID | str, body: object, *, csrf: bool = True
) -> httpx.Response:
    """Send ``createTaskCycleClosure`` through the real route, in English."""
    headers = {"Accept-Language": "en"}
    return await browser.request(
        "POST", closure_path(task_id), csrf=csrf, json=body, headers=headers
    )


async def send_retry(
    browser: Browser, task_id: uuid.UUID | str, body: object = RETRY, *, csrf: bool = True
) -> httpx.Response:
    """Send ``createTaskIaaRetry`` through the real route, in English."""
    headers = {"Accept-Language": "en"}
    return await browser.request("POST", retry_path(task_id), csrf=csrf, json=body, headers=headers)


Send = Callable[..., Awaitable[httpx.Response]]

ACTIONS: Mapping[str, Send] = {
    "return": partial(send_closure, body=closure()),
    "complete": partial(send_closure, body=closure("completed")),
    "retry": send_retry,
}
"""The three actions, each called with a browser and a task."""


KEPT_TABLES = (
    TaskTrialRound,
    TaskSampleSnapshot,
    TaskRun,
    TaskRunItem,
    TaskAnnotationAssignment,
    AnnotationRecord,
    AnnotationReviewUnit,
    AnnotationHistoryEvent,
    TaskAnnotationExclusion,
    Submission,
    TaskTrialIaaResult,
)
"""What closing a cycle never touches."""


async def kept_rows(db: AsyncSession) -> dict[str, list[tuple[Any, ...]]]:
    """Return every row of ``KEPT_TABLES`` as committed now, over all tasks."""
    await db.commit()
    found: dict[str, list[tuple[Any, ...]]] = {}
    for model in KEPT_TABLES:
        rows = await db.execute(select(*model.__table__.columns))
        found[model.__tablename__] = sorted((tuple(row) for row in rows), key=repr)
    return found


@dataclass(frozen=True)
class CycleState:
    """The task and its cycles as committed now.

    Attributes:
        status: The task's status.
        updated_at: The task's last change.
        current: The number of the cycle the task points at.
        cycles: How each cycle was closed and why, the oldest first; ``(None, "")`` when open.
        reasons: The reason codes of the task's status changes, oldest first.
    """

    status: str
    updated_at: Any
    current: int | None
    cycles: tuple[tuple[str | None, str], ...]
    reasons: tuple[str, ...]


async def cycle_state(db: AsyncSession, task_id: uuid.UUID) -> CycleState:
    """Read what closing a cycle changes."""
    records = await status_records(db, task_id)
    task = await db.get_one(Task, task_id, populate_existing=True)
    cycles = list(
        await db.scalars(
            select(TaskRunCycle)
            .where(TaskRunCycle.task_id == task_id)
            .order_by(TaskRunCycle.cycle_no)
            .execution_options(populate_existing=True)
        )
    )
    assert all((cycle.closed_at is None) == (cycle.close_reason is None) for cycle in cycles)
    current = {cycle.id: cycle.cycle_no for cycle in cycles}
    return CycleState(
        status=task.status,
        updated_at=task.updated_at,
        current=None if task.current_run_cycle_id is None else current[task.current_run_cycle_id],
        cycles=tuple((cycle.close_reason, cycle.rejection_reason) for cycle in cycles),
        reasons=tuple(record.payload_summary["details"]["reason_code"] for record in records),
    )
