"""Shared helpers for the annotation workspace's tests (spec 04-02, #1279).

``Workspace`` is one annotator who reads a task through the real routes. ``save_guideline`` and
``hand_over`` write what a project leader does, straight to the tables. The texts are made up
and hold no ground-truth answer (Hard Rule 6).
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.models import (
    AnnotationRecord,
    Task,
    TaskAnnotationAssignment,
    TaskGuidelineVersion,
)
from tests.factories.datasets import SourceFile
from tests.support.annotation_list import acting_path, member_of, ok_data, set_config
from tests.support.annotation_work import WHEN
from tests.support.browser import Browser
from tests.support.frozen_settings import default_fragments
from tests.support.publications import ReadyTask, add_ready_task
from tests.support.task_list import Role, sign_in

__all__ = [
    "FRAME",
    "ITEM",
    "PARTS",
    "QUEUE",
    "Workspace",
    "add_workspace",
    "hand_over",
    "part_path",
    "save_guideline",
]

FRAME = "annotation-workspace"
"""The last part of ``getAnnotationWorkspace``'s path."""

QUEUE = "annotation-workspace-items"
"""The last part of ``listAnnotationWorkspaceItems``' path."""

ITEM = f"{QUEUE}/00000000-0000-4000-8000-000000001279"
"""The last parts of ``getAnnotationWorkspaceItem``'s path, for an item that does not exist."""

PARTS = (FRAME, QUEUE, ITEM)


def part_path(task_id: uuid.UUID | str, part: str, role: str = "annotator") -> str:
    """Return the path of ``part`` of a task for somebody acting as ``role``."""
    return acting_path(task_id, role, part)


@dataclass(frozen=True)
class Workspace:
    """An annotator of a task and their signed-in browser."""

    task: ReadyTask
    browser: Browser
    member: uuid.UUID

    async def ask(self, part: str, *, locale: str = "en", **params: Any) -> httpx.Response:
        """Read ``part`` of the dry run, or of what ``params`` say."""
        return await self.browser.request(
            "GET",
            part_path(self.task.id, part),
            params={"runType": "dry_run", **params},
            headers={"Accept-Language": locale},
        )

    async def frame(self, wanted: object = None, **params: Any) -> dict[str, Any]:
        """Return the frame, asked for with ``wanted`` as the item to open."""
        more = {} if wanted is None else {"datasetItemId": str(wanted)}
        return ok_data(await self.ask(FRAME, **more, **params))

    async def queue(self, **params: Any) -> dict[str, Any]:
        """Return a page of the left column."""
        return ok_data(await self.ask(QUEUE, **params))

    async def question(self, item: object, **params: Any) -> dict[str, Any]:
        """Return one question."""
        return ok_data(await self.ask(f"{QUEUE}/{item}", **params))

    async def fields(self, item: object) -> list[tuple[str, str, str, str]]:
        """Return the fields of a question as name, role, format and text."""
        fields = (await self.question(item))["fields"]
        keys = {"name", "role", "format", "text", "turns"}
        assert all(set(each) == keys for each in fields)
        return [(each["name"], each["role"], each["format"], each["text"]) for each in fields]


async def add_workspace(
    client: httpx.AsyncClient,
    db: AsyncSession,
    files: Sequence[SourceFile] | None = None,
    *,
    email: str = "caller@example.com",
    **task: Any,
) -> Workspace:
    """Write a task whose input is ``text``, without a round, and sign an annotator of it in.

    The settings of its output types are the declared defaults.
    """
    ready = await add_ready_task(client, db, status="dry_run_in_progress", files=files, **task)
    outputs = task.get("outputs", ("single_label",))
    await set_config(
        db, ready.id, field_role_map={"text": "input"}, output_configs=default_fragments(*outputs)
    )
    browser = await sign_in(client, db, email, Role(ready.id, "annotator"))
    return Workspace(ready, browser, await member_of(db, ready.id, email))


async def save_guideline(
    db: AsyncSession, task_id: uuid.UUID, *, annotator: str, reviewer: str = "", **more: Any
) -> None:
    """Save the guideline as a new version, the task's current one from now on, and commit."""
    task = await db.get_one(Task, task_id, populate_existing=True)
    highest = await db.scalar(
        select(func.max(TaskGuidelineVersion.version_no)).where(
            TaskGuidelineVersion.task_id == task_id
        )
    )
    version = TaskGuidelineVersion(
        id=uuid.uuid4(),
        task_id=task_id,
        version_no=(highest or 0) + 1,
        annotator_guideline_text=annotator,
        reviewer_guideline_text=reviewer,
        content_digest=uuid.uuid4().hex * 2,
        **more,
    )
    db.add(version)
    await db.flush()
    task.current_guideline_version_id = version.id
    await db.commit()


async def hand_over(db: AsyncSession, slot_id: uuid.UUID, successor: uuid.UUID | None) -> None:
    """Give a slot to somebody else as #1258 will, a draft of it abandoned, and commit."""
    await db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.assignment_id == slot_id, AnnotationRecord.status == "saved")
        .values(status="abandoned", abandoned_at=WHEN)
    )
    await db.execute(
        update(TaskAnnotationAssignment)
        .where(TaskAnnotationAssignment.id == slot_id)
        .values(assignee_membership_id=successor)
    )
    await db.commit()
