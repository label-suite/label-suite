"""Shared helpers for the annotation list's tests (spec 04-01, #773).

``work_on`` writes what the annotators of a round did with their items; submitting has no entry
point until #779. The answers are made up and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any

import httpx
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskConfigVersion,
    TaskItemSearchText,
)
from app.modules.task.repository import TaskMembershipRepository
from app.modules.task.work_states import AnnotationRecordStatus
from tests.support.annotation_work import WHEN, WorkRun, add_record
from tests.support.browser import Browser
from tests.support.closing import exclusion_of
from tests.support.search_texts import prepare_search_texts
from tests.support.task_list import user_id_of
from tests.support.trial_rounds import RoundRow

__all__ = [
    "DRAFT",
    "ITEMS",
    "SENT",
    "TASK",
    "TASKS",
    "UNTOUCHED",
    "acting_path",
    "exclude_slot",
    "member_of",
    "ok_data",
    "pick",
    "read_as",
    "resubmit",
    "set_config",
    "set_task",
    "work_on",
]

TASKS = "/api/v1/annotation-tasks"
"""The path of ``listAnnotationTasks``."""

TASK = "annotation-task"
"""The last part of ``getAnnotationTask``'s path."""

ITEMS = "annotation-items"
"""The last part of ``listAnnotationItems``' path."""

SENT: AnnotationRecordStatus = "submitted"
DRAFT: AnnotationRecordStatus = "saved"
UNTOUCHED: AnnotationRecordStatus | None = None


def acting_path(task_id: uuid.UUID | str, role: str, part: str) -> str:
    """Return the path of ``part`` of a task for somebody acting as ``role``."""
    return f"/api/v1/tasks/{task_id}/acting-roles/{role}/{part}"


async def read_as(
    browser: Browser, task_id: uuid.UUID | str, role: str, part: str, **params: str | int
) -> httpx.Response:
    """Send the ``GET`` of ``part`` acting as ``role``, in English, with ``params`` as the query."""
    return await browser.request(
        "GET",
        acting_path(task_id, role, part),
        params=params,
        headers={"Accept-Language": "en"},
    )


def ok_data(response: httpx.Response) -> dict[str, Any]:
    """Assert a ``200`` and return its ``data``."""
    assert response.status_code == 200, response.text
    data: dict[str, Any] = response.json()["data"]
    return data


async def pick(browser: Browser, **params: str | int) -> dict[str, Any]:
    """Return a page of ``listAnnotationTasks``, in English, with ``params`` as the query."""
    return ok_data(
        await browser.request("GET", TASKS, params=params, headers={"Accept-Language": "en"})
    )


async def set_task(db: AsyncSession, task_id: uuid.UUID, **values: Any) -> None:
    """Write ``values`` to the task directly, as test set-up, and commit."""
    await db.execute(update(Task).where(Task.id == task_id).values(**values))
    await db.commit()


async def set_config(db: AsyncSession, task_id: uuid.UUID, **changes: Any) -> None:
    """Change keys of the task's current configuration directly, as test set-up, and commit.

    A real version never changes, so its search texts are made again from the new one.
    """
    task = await db.get_one(Task, task_id, populate_existing=True)
    version = await db.get_one(TaskConfigVersion, task.current_config_version_id)
    version.config_payload = {**version.config_payload, **changes}
    await db.execute(
        delete(TaskItemSearchText).where(TaskItemSearchText.config_version_id == version.id)
    )
    await prepare_search_texts(db, task_id)


async def member_of(
    db: AsyncSession, task_id: uuid.UUID, email: str, role: TaskRole = "annotator"
) -> uuid.UUID:
    """Return the account's active membership of ``role`` in the task."""
    member = await TaskMembershipRepository(db).active_id(
        task_id, await user_id_of(db, email), role
    )
    assert member is not None
    return member


async def work_on(
    db: AsyncSession,
    task_id: uuid.UUID,
    run: RoundRow,
    states: Sequence[AnnotationRecordStatus | None],
    *,
    at: datetime | Sequence[datetime] = WHEN,
) -> None:
    """Write and commit what the assignee of each slot did, in the order of ``run.slots``.

    Args:
        db: The test session; committed.
        task_id: The task.
        run: The round or official run; every slot with a state is assigned.
        states: One per slot: ``SENT``, ``DRAFT`` or ``UNTOUCHED``; the slots after the last
            one are not touched.
        at: When, one time for all of them or one each.
    """
    work = WorkRun(task_id, run.cycle_id, run.run_id)
    for number, (slot, state) in enumerate(zip(run.slots, states, strict=False)):
        if state is None:
            continue
        assignee = await db.scalar(
            select(TaskAnnotationAssignment.assignee_membership_id).where(
                TaskAnnotationAssignment.id == slot
            )
        )
        assert assignee is not None
        when = at if isinstance(at, datetime) else at[number]
        await add_record(db, work, slot, assignee, state, at=when)


async def resubmit(db: AsyncSession, slot_id: uuid.UUID, at: datetime) -> None:
    """Change a submitted answer and submit it again at ``at``, and commit.

    ``submitted_at`` is the first submission and never changes; a later one raises the version
    and the time it was saved (spec 04-01 §任務資訊卡 第 19 條, #1321).
    """
    await db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.assignment_id == slot_id, AnnotationRecord.status == SENT)
        .values(version=AnnotationRecord.version + 1, saved_at=at)
    )
    await db.commit()


async def exclude_slot(db: AsyncSession, slot_id: uuid.UUID) -> None:
    """Exclude one slot the way #1258 will, and commit."""
    db.add(await exclusion_of(db, slot_id))
    await db.commit()
