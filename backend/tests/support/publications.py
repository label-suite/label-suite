"""Sending publications and reading what they left behind (spec task-publication; #1146).

``send_publication`` sends ``createTaskPublication`` through the real route with a fresh
``Idempotency-Key`` unless one is given. ``left_behind`` counts every row a publication
writes, over all tasks, so a refusal can show that it wrote nothing. ``add_ready_task``
writes a task that meets every condition, with its members and roster, straight to the test
database. The texts are plainly made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import (
    Task,
    TaskAnnotationAssignment,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from app.modules.task.statuses import TaskStatus
from tests.factories.accounts import add_user
from tests.factories.tasks import DEFAULT_CONFIG, add_membership, add_task
from tests.support.browser import Browser
from tests.support.task_list import Role, sign_in

__all__ = [
    "FIRST_ROUND",
    "NOTHING",
    "LeftBehind",
    "ReadyTask",
    "add_ready_task",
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


@dataclass(frozen=True)
class ReadyTask:
    """A task a project leader can publish.

    Attributes:
        id: The task.
        leader: The signed-in project leader.
        annotators: The active annotators' memberships, in member-list order.
        reviewers: The memberships on the review roster, the arbiters last.
    """

    id: uuid.UUID
    leader: Browser
    annotators: tuple[uuid.UUID, ...]
    reviewers: tuple[uuid.UUID, ...]


async def _members(
    db: AsyncSession, task_id: uuid.UUID, role: TaskRole, count: int
) -> tuple[uuid.UUID, ...]:
    found: list[uuid.UUID] = []
    for _ in range(count):
        user = await add_user(db, email=f"{role}-{uuid.uuid4().hex}@example.com", plain=None)
        member = await add_membership(db, task_id=task_id, user_id=user.id, task_role=role)
        found.append(member.id)
    return tuple(found)


async def add_ready_task(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    declared: int | None = 100,
    sampling_value: int = 20,
    min_annotators: int = 3,
    annotators: int = 3,
    reviewers: int = 1,
    arbiters: int = 1,
    status: TaskStatus = "draft",
    outputs: Sequence[str] = ("single_label",),
    overrides: Mapping[str, float] | None = None,
) -> ReadyTask:
    """Write a task with its team and sign its project leader in.

    Args:
        client: The test client of the app.
        db: The test session; every write is committed.
        declared: The record count the configuration declares; ``None`` declares none.
        sampling_value: Items a dry-run round draws.
        min_annotators: Annotators each dry-run item needs.
        annotators: How many active annotators the task has.
        reviewers: How many reviewers on the roster do not arbitrate.
        arbiters: How many reviewers on the roster arbitrate.
        status: The task status.
        outputs: The output types.
        overrides: The stored target thresholds by output type.
    """
    creator = await add_user(db, email=f"creator-{uuid.uuid4().hex}@example.com", plain=None)
    config = dict(DEFAULT_CONFIG)
    if declared is not None:
        config["dataset_record_count"] = declared
    task = await add_task(
        db,
        created_by=creator.id,
        name="Publication task",
        status=status,
        config=config,
        outputs=outputs,
        sampling_value=sampling_value,
    )
    await db.execute(
        update(Task)
        .where(Task.id == task.id)
        .values(min_annotators=min_annotators, target_agreement_overrides=dict(overrides or {}))
    )
    await db.commit()
    team = await _members(db, task.id, "annotator", annotators)
    roster = await _members(db, task.id, "reviewer", reviewers + arbiters)
    db.add_all(
        TaskReviewerRosterMember(
            task_id=task.id,
            reviewer_membership_id=member,
            can_arbitrate=position >= reviewers,
            sort_order=position,
        )
        for position, member in enumerate(roster)
    )
    await db.commit()
    leader = await sign_in(
        client, db, f"leader-{uuid.uuid4().hex}@example.com", Role(task.id, "project_leader")
    )
    return ReadyTask(task.id, leader, team, roster)
