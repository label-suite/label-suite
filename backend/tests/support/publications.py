"""Sending publications and reading what they left behind (spec task-publication; #1146).

``send_publication`` sends ``createTaskPublication`` through the real route with a fresh
``Idempotency-Key`` unless one is given. ``left_behind`` counts every row a publication
writes, over all tasks, so a refusal can show that it wrote nothing. ``add_ready_task``
writes a task that meets every condition, with its members, its roster and an imported
dataset, to the test database. The texts are plainly made up and hold no ground-truth answer
(Hard Rule 6).
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.core.clock import utc_now
from app.core.permissions import TaskRole
from app.modules.account.models import User
from app.modules.task.models import (
    Task,
    TaskAnnotationAssignment,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from app.modules.task.statuses import TaskStatus
from tests.factories.accounts import add_user
from tests.factories.datasets import SourceFile
from tests.factories.tasks import DEFAULT_CONFIG, add_membership, add_task
from tests.support.bound_dataset import BoundDataset, bind_dataset
from tests.support.browser import Browser
from tests.support.task_list import Role, sign_in

__all__ = [
    "FIRST_ROUND",
    "NOTHING",
    "LeftBehind",
    "ReadyTask",
    "StoredRun",
    "add_ready_task",
    "add_team",
    "close_account",
    "end_round",
    "left_behind",
    "next_round",
    "notes",
    "official",
    "overview_path",
    "publication_path",
    "published",
    "send_publication",
    "status_records",
    "stored_runs",
]

FIRST_ROUND: Mapping[str, Any] = {
    "kind": "dry_run",
    "cycleNo": None,
    "latestRoundNo": None,
    "revisionNotes": None,
}
"""The body that publishes R1 of a draft, whichever cycle that opens."""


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
        dataset: The dataset it is bound to; ``None`` without one.
    """

    id: uuid.UUID
    leader: Browser
    annotators: tuple[uuid.UUID, ...]
    reviewers: tuple[uuid.UUID, ...]
    dataset: BoundDataset | None = None

    @property
    def items(self) -> tuple[uuid.UUID, ...]:
        """The items of its dataset, in source order."""
        return () if self.dataset is None else self.dataset.items


async def _members(
    db: AsyncSession, task_id: uuid.UUID, role: TaskRole, count: int
) -> tuple[uuid.UUID, ...]:
    found: list[uuid.UUID] = []
    for _ in range(count):
        user = await add_user(db, email=f"{role}-{uuid.uuid4().hex}@example.com", plain=None)
        member = await add_membership(db, task_id=task_id, user_id=user.id, task_role=role)
        found.append(member.id)
    return tuple(found)


async def add_team(
    db: AsyncSession, task_id: uuid.UUID, *, annotators: int, reviewers: int, arbiters: int
) -> tuple[tuple[uuid.UUID, ...], tuple[uuid.UUID, ...]]:
    """Add active annotators and a review roster to a task; return both, the arbiters last."""
    team = await _members(db, task_id, "annotator", annotators)
    roster = await _members(db, task_id, "reviewer", reviewers + arbiters)
    db.add_all(
        TaskReviewerRosterMember(
            task_id=task_id,
            reviewer_membership_id=member,
            can_arbitrate=position >= reviewers,
            sort_order=position,
        )
        for position, member in enumerate(roster)
    )
    await db.commit()
    return team, roster


async def close_account(
    db: AsyncSession, membership_id: uuid.UUID, *, deleted: bool = False
) -> None:
    """Disable or delete the platform account of a member, who stays active in the task."""
    gone = {"anonymized_code": "ABC234", "anonymized_at": utc_now()}
    owner = select(TaskMembership.user_id).where(TaskMembership.id == membership_id)
    await db.execute(
        update(User)
        .where(User.id == owner.scalar_subquery())
        .values(is_active=False, **(gone if deleted else {}))
        .execution_options(synchronize_session=False)
    )
    await db.commit()


async def add_ready_task(
    client: httpx.AsyncClient,
    db: AsyncSession,
    *,
    declared: int | None = 100,
    rows: int | None = 100,
    files: Sequence[SourceFile] | None = None,
    sampling_value: int = 20,
    min_annotators: int = 3,
    annotators: int = 3,
    reviewers: int = 1,
    arbiters: int = 1,
    status: TaskStatus = "draft",
    outputs: Sequence[str] = ("single_label",),
    overrides: Mapping[str, float] | None = None,
    prepared: bool = True,
) -> ReadyTask:
    """Write a task with its team and sign its project leader in.

    Args:
        client: The test client of the app.
        db: The test session; every write is committed.
        declared: The record count the configuration declares; ``None`` declares none.
        rows: How many records its dataset has; ``None`` binds no dataset.
        files: The source files of its dataset, in place of ``rows`` plain records.
        sampling_value: Items a dry-run round draws.
        min_annotators: Annotators each dry-run item needs.
        annotators: How many active annotators the task has.
        reviewers: How many reviewers on the roster do not arbitrate.
        arbiters: How many reviewers on the roster arbitrate.
        status: The task status.
        outputs: The output types.
        overrides: The stored target thresholds by output type.
        prepared: Whether the search texts are there already, as after an earlier publication.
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
    dataset = (
        None
        if rows is None
        else await bind_dataset(db, task.id, rows=rows, files=files, prepared=prepared)
    )
    team, roster = await add_team(
        db, task.id, annotators=annotators, reviewers=reviewers, arbiters=arbiters
    )
    leader = await sign_in(
        client, db, f"leader-{uuid.uuid4().hex}@example.com", Role(task.id, "project_leader")
    )
    return ReadyTask(task.id, leader, team, roster, dataset)


def notes(
    findings: str = "測試用的前一輪發現",
    summary: str | None = None,
    reason: str | None = "測試用的理由",
) -> dict[str, str | None]:
    """Return revision notes; by default the guideline did not change."""
    return {
        "priorRoundFindings": findings,
        "guidelineChangeSummary": summary,
        "noChangeReason": reason,
    }


def next_round(
    latest: int, revision: Mapping[str, Any] | None = None, *, cycle: int = 1
) -> dict[str, Any]:
    """Return the body that publishes the round after ``latest`` of ``cycle``."""
    return {
        "kind": "dry_run",
        "cycleNo": cycle,
        "latestRoundNo": latest,
        "revisionNotes": notes() if revision is None else dict(revision),
    }


def official(latest: int, *, cycle: int = 1) -> dict[str, Any]:
    """Return the body that starts the official run after round ``latest`` of ``cycle``."""
    return {
        "kind": "official_run",
        "cycleNo": cycle,
        "latestRoundNo": latest,
        "revisionNotes": None,
    }


async def published(
    task: ReadyTask, body: object = FIRST_ROUND, *, key: uuid.UUID | None = None
) -> dict[str, Any]:
    """Publish and return ``data``; it must succeed as a new publication."""
    response = await send_publication(task.leader, task.id, body, key=key)
    assert response.status_code == 201, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def end_round(db: AsyncSession, task_id: uuid.UUID, *, iaa_status: str = "done") -> None:
    """End the task's latest round and wait for confirmation, as #1147 will."""
    await db.commit()
    task = await db.get_one(Task, task_id, populate_existing=True)
    latest = await db.scalar(
        select(func.max(TaskTrialRound.round_no)).where(
            TaskTrialRound.task_run_cycle_id == task.current_run_cycle_id
        )
    )
    await db.execute(
        update(TaskTrialRound)
        .where(
            TaskTrialRound.task_run_cycle_id == task.current_run_cycle_id,
            TaskTrialRound.round_no == latest,
        )
        .values(
            completed_at=datetime(2026, 12, 22, 8, 0, tzinfo=UTC), iaa_computation_status=iaa_status
        )
    )
    await db.execute(
        update(Task).where(Task.id == task_id).values(status="waiting_iaa_confirmation")
    )
    await db.commit()


@dataclass(frozen=True)
class StoredRun:
    """One run as stored: its list in order and who got each item, by slot number.

    Attributes:
        run: The run.
        round: Its trial round; ``None`` for the official run.
        snapshot: Its selection snapshot.
        cycle: Its cycle.
        items: The drawn items, in list order.
        slots: The assignees of each item, in slot order.
    """

    run: TaskRun
    round: TaskTrialRound | None
    snapshot: TaskSampleSnapshot
    cycle: TaskRunCycle
    items: tuple[uuid.UUID, ...]
    slots: Mapping[uuid.UUID, tuple[uuid.UUID | None, ...]]

    @property
    def assignees(self) -> list[uuid.UUID | None]:
        """Every assignment in list order."""
        return [member for item in self.items for member in self.slots[item]]


async def stored_runs(db: AsyncSession, task_id: uuid.UUID) -> list[StoredRun]:
    """Return every run of the task as committed now, in the order they were published."""
    await db.commit()
    fresh = {"populate_existing": True}
    runs = await db.scalars(
        select(TaskRun)
        .join(TaskRunCycle, TaskRunCycle.id == TaskRun.task_run_cycle_id)
        .outerjoin(TaskTrialRound, TaskTrialRound.id == TaskRun.trial_round_id)
        .where(TaskRun.task_id == task_id)
        .order_by(
            TaskRunCycle.cycle_no,
            TaskTrialRound.round_no.is_(None),
            TaskTrialRound.round_no,
        )
        .execution_options(**fresh)
    )
    found: list[StoredRun] = []
    for run in list(runs):
        rows = await db.execute(
            select(TaskRunItem.dataset_item_id, TaskRunItem.list_position)
            .where(TaskRunItem.task_run_id == run.id)
            .order_by(TaskRunItem.list_position)
        )
        numbered = [(item, position) for item, position in rows]
        assert [position for _, position in numbered] == list(range(1, len(numbered) + 1))
        slots: dict[uuid.UUID, list[uuid.UUID | None]] = {item: [] for item, _ in numbered}
        for slot in await db.scalars(
            select(TaskAnnotationAssignment)
            .where(TaskAnnotationAssignment.task_run_id == run.id)
            .order_by(TaskAnnotationAssignment.slot_no)
            .execution_options(**fresh)
        ):
            slots[slot.dataset_item_id].append(slot.assignee_membership_id)
        found.append(
            StoredRun(
                run=run,
                round=None
                if run.trial_round_id is None
                else await db.get_one(TaskTrialRound, run.trial_round_id, populate_existing=True),
                snapshot=await db.get_one(TaskSampleSnapshot, run.sample_snapshot_id),
                cycle=await db.get_one(TaskRunCycle, run.task_run_cycle_id, populate_existing=True),
                items=tuple(item for item, _ in numbered),
                slots={item: tuple(members) for item, members in slots.items()},
            )
        )
    return found


async def status_records(db: AsyncSession, task_id: uuid.UUID) -> list[AuditEvent]:
    """Return the task's status-change records, oldest first."""
    await db.commit()
    return list(
        await db.scalars(
            select(AuditEvent)
            .where(AuditEvent.task_id == task_id, AuditEvent.action == "task.status_changed")
            .order_by(AuditEvent.id)
        )
    )
