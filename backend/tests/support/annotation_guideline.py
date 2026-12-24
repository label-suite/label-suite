"""Guideline files and confirmations for the annotation workspace's tests (#1280).

``stored_asset`` puts a real file into the upload storage the app serves from and returns what a
guideline version keeps of it; ``asset`` returns the same without any file behind it. ``confirm``
writes a confirmation straight to the table. ``open_file`` and ``send_confirmation`` go through the
real routes. The contents are made up (Hard Rule 6).
"""

import io
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.upload_storage import UploadStorage
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_POLICY, guideline_scope
from app.modules.task.models import Task, TaskGuidelineConfirmation
from tests.support.annotation_workspace import Workspace, part_path

__all__ = [
    "CONFIRMATION",
    "FILES",
    "asset",
    "confirm",
    "confirmations",
    "current_guideline",
    "open_file",
    "send_confirmation",
    "stored_asset",
]


def asset(name: str, media_type: str = "application/pdf", **changes: Any) -> dict[str, Any]:
    """Return what a version keeps of an attachment that the storage does not hold."""
    return {
        "object_key": f"{uuid.uuid4().hex}/{uuid.uuid4().hex}",
        "filename": name,
        "media_type": media_type,
        "byte_size": 734_173_417,
    } | changes


def stored_asset(root: Path, task_id: uuid.UUID, name: str, content: bytes) -> dict[str, Any]:
    """Store a file as an attachment of the task and return what a version keeps of it.

    Args:
        root: The upload storage's root: ``tmp_path / "uploads"`` for the test client.
        task_id: The task.
        name: The original file name; its extension decides the media type.
        content: The bytes, which must match the extension.
    """
    batch = UploadStorage(root).begin(guideline_scope(task_id))
    saved = batch.stage(io.BytesIO(content), name, GUIDELINE_ATTACHMENT_POLICY)
    batch.publish()
    batch.retain()
    return {
        "object_key": saved.object_key,
        "filename": name,
        "media_type": saved.media_type,
        "byte_size": saved.byte_size,
    }


async def current_guideline(db: AsyncSession, task_id: uuid.UUID) -> uuid.UUID:
    """Return the task's newest guideline version, which the next round will pin."""
    await db.rollback()
    found = await db.scalar(select(Task.current_guideline_version_id).where(Task.id == task_id))
    assert found is not None
    return found


async def confirm(
    db: AsyncSession, user_id: uuid.UUID, version_id: uuid.UUID, at: datetime | None = None
) -> None:
    """Write that the account confirmed the version, and commit."""
    db.add(
        TaskGuidelineConfirmation(
            user_id=user_id, guideline_version_id=version_id, confirmed_at=at or utc_now()
        )
    )
    await db.commit()


async def confirmations(db: AsyncSession) -> list[tuple[uuid.UUID, uuid.UUID, datetime]]:
    """Return who confirmed which version when, as committed now, the earliest first."""
    await db.rollback()
    row = TaskGuidelineConfirmation
    found = await db.execute(
        select(row.user_id, row.guideline_version_id, row.confirmed_at).order_by(row.confirmed_at)
    )
    return [(user_id, version_id, at) for user_id, version_id, at in found]


FILES = "annotation-guideline-files"
"""The first of the last two parts of ``getAnnotationGuidelineFile``'s path."""

CONFIRMATION = "annotation-guideline-confirmation"
"""The last part of ``updateAnnotationGuidelineConfirmation``'s path."""


async def open_file(
    mine: Workspace, index: object = 0, guideline_id: object = None, **params: Any
) -> httpx.Response:
    """Open a file of the instructions as the page does, with the version of the frame."""
    if guideline_id is None:
        guideline_id = (await mine.frame())["guidelineId"]
    return await mine.ask(f"{FILES}/{index}", **{"guidelineId": str(guideline_id), **params})


async def send_confirmation(
    mine: Workspace, guideline_id: object, *, csrf: bool = True, **changes: Any
) -> httpx.Response:
    """Confirm having read ``guideline_id`` for the dry run, or what ``changes`` say."""
    return await mine.browser.request(
        "PUT",
        part_path(mine.task.id, CONFIRMATION),
        csrf=csrf,
        json={"runType": "dry_run", "guidelineId": str(guideline_id), **changes},
        headers={"Accept-Language": "en"},
    )
