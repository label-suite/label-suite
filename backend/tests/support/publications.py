"""Sending publications and reading what they left behind (spec task-publication; #1146).

``send_publication`` sends ``createTaskPublication`` through the real route with a fresh
``Idempotency-Key`` unless one is given. ``left_behind`` counts every row a publication
writes, over all tasks, so a refusal can show that it wrote nothing. The texts are plainly
made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    TaskAnnotationAssignment,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from tests.support.browser import Browser

__all__ = [
    "FIRST_ROUND",
    "NOTHING",
    "LeftBehind",
    "left_behind",
    "overview_path",
    "publication_path",
    "send_publication",
]

FIRST_ROUND: Mapping[str, Any] = {
    "kind": "dry_run",
    "latestRoundNo": None,
    "revisionNotes": None,
}
"""The body that publishes R1 of a draft."""


def publication_path(task_id: uuid.UUID | str) -> str:
    """The path of ``createTaskPublication``."""
    return f"/api/v1/tasks/{task_id}/task-publications"


def overview_path(task_id: uuid.UUID | str) -> str:
    """The path of ``getTaskOverview``."""
    return f"/api/v1/tasks/{task_id}/task-overview"


async def send_publication(
    browser: Browser,
    task_id: uuid.UUID | str,
    body: object = FIRST_ROUND,
    *,
    key: uuid.UUID | str | None = None,
    csrf: bool = True,
) -> httpx.Response:
    """Send ``body`` under ``key``, a new one when omitted, in English."""
    headers = {"Idempotency-Key": str(key or uuid.uuid4()), "Accept-Language": "en"}
    return await browser.request(
        "POST", publication_path(task_id), csrf=csrf, json=body, headers=headers
    )


@dataclass(frozen=True)
class LeftBehind:
    """How many rows of each table publishing writes exist, over all tasks."""

    cycles: int
    snapshots: int
    rounds: int
    runs: int
    items: int
    slots: int


NOTHING = LeftBehind(cycles=0, snapshots=0, rounds=0, runs=0, items=0, slots=0)
"""What a refused first publication leaves behind."""


async def left_behind(db: AsyncSession) -> LeftBehind:
    """Count the rows as committed now."""
    await db.commit()
    counts = [
        await db.scalar(select(func.count()).select_from(model)) or 0
        for model in (
            TaskRunCycle,
            TaskSampleSnapshot,
            TaskTrialRound,
            TaskRun,
            TaskRunItem,
            TaskAnnotationAssignment,
        )
    ]
    return LeftBehind(*counts)
