"""Requests that change the source files of a draft (spec task-dataset-replacement).

``Draft`` is a task made through ``createTask`` with its signed-in project leader. It asks for
the impact and sends the change the way the settings page does, starting from the settings as
stored, so a test names only what it changes. ``state_of`` reads everything a change may write,
to compare before and after a refused one.
"""

import uuid
from collections.abc import AsyncIterator, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditEvent
from app.modules.dataset.models import DatasetVersion
from app.modules.dataset.stored_files import REVIEW_NAMESPACE, SOURCE_NAMESPACE
from app.modules.task.models import Task, TaskConfigVersion
from tests.factories.datasets import SourceFile
from tests.support.browser import Browser
from tests.support.task_create import dataset_fields, dataset_parts, form_parts, stored_files
from tests.support.task_create_dataset import dataset_counts, send_dataset
from tests.support.task_settings import read_detail

__all__ = [
    "Draft",
    "Parts",
    "create_draft",
    "dataset_files",
    "problems_of",
    "state_of",
    "versions_of",
]

type Parts = list[tuple[str, tuple[str | None, bytes, str]]]

_SECTION = ("name", "categories", "inputType", "outputTypes", "fieldRoles")


@dataclass(frozen=True)
class Draft:
    """A draft task and its project leader."""

    leader: Browser
    id: uuid.UUID

    def path(self, name: str) -> str:
        """Return the path of one of the task's own resources."""
        return f"/api/v1/tasks/{self.id}/{name}"

    async def detail(self) -> dict[str, Any]:
        """Return the settings as stored now."""
        return await read_detail(self.leader, self.id)

    async def dataset(self) -> dict[str, Any]:
        """Return ``getTaskDataset``'s ``dataset``."""
        response = await self.leader.request("GET", self.path("task-dataset"))
        assert response.status_code == 200, response.text
        found: dict[str, Any] = response.json()["data"]["dataset"]
        return found

    async def section(self, **changes: Any) -> tuple[str, dict[str, Any]]:
        """Return the current ``revision`` and the basic info section with ``changes``."""
        detail = await self.detail()
        body = {name: detail[name] for name in (*_SECTION, "listTitle", "threadFields")}
        return detail["revision"], {**body, "rowSource": [], **changes}

    async def impact(
        self,
        kept: Sequence[int],
        files: int = 0,
        records: int = 0,
        size: int = 0,
        *,
        browser: Browser | None = None,
        **changes: Any,
    ) -> httpx.Response:
        """Ask what the change would reset; ``changes`` replace keys of the section."""
        revision, body = await self.section(**changes)
        change = {
            "keptSources": list(kept),
            "newFileCount": files,
            "newRecordCount": records,
            "newByteSize": size,
        }
        sent = {"revision": revision, **body, "dataset": change, **changes}
        who = browser or self.leader
        return await who.request("POST", self.path("task-dataset-impacts"), csrf=True, json=sent)

    async def request(
        self, kept: Sequence[int], files: Sequence[SourceFile] = (), **changes: Any
    ) -> tuple[str, Parts]:
        """Return the ``revision`` and the form parts of a change."""
        revision, body = await self.section(**changes)
        fields = {
            **body,
            "dataset": {"keptSources": list(kept), **dataset_fields(files)},
            "acknowledgeResets": True,
            **changes,
        }
        return revision, form_parts(fields, dataset_parts(files))

    async def replace(
        self, kept: Sequence[int], files: Sequence[SourceFile] = (), **changes: Any
    ) -> httpx.Response:
        """Send the change."""
        return await self.send(*await self.request(kept, files, **changes))

    async def send(
        self, revision: str, parts: Parts, *, browser: Browser | None = None
    ) -> httpx.Response:
        """Send prepared form parts, also a second time."""
        return await (browser or self.leader).request(
            "PUT",
            self.path("task-dataset"),
            csrf=True,
            files=parts,
            headers={"X-Expected-Revision": revision},
        )

    async def stream(
        self, revision: str, content_type: str, content: AsyncIterator[bytes]
    ) -> httpx.Response:
        """Send an encoded form piece by piece."""
        headers = {"X-Expected-Revision": revision, "Content-Type": content_type}
        return await self.leader.request(
            "PUT", self.path("task-dataset"), csrf=True, content=content, headers=headers
        )


async def create_draft(leader: Browser, files: Sequence[SourceFile], **fields: Any) -> Draft:
    """Create a task with ``files``; ``fields`` replace keys of the payload."""
    response = await send_dataset(leader, files, **fields)
    assert response.status_code == 201, response.text
    return Draft(leader, uuid.UUID(response.json()["data"]["taskId"]))


def problems_of(response: httpx.Response) -> list[tuple[str, str]]:
    """Assert a ``400 TASK_SETTINGS_INVALID`` and return its ``(field, code)`` items."""
    body = response.json()
    assert (response.status_code, body["code"]) == (400, "TASK_SETTINGS_INVALID"), response.text
    assert body["data"] is None
    assert all(item["location"] == "body" and item["message"] for item in body["errors"])
    return [(item["field"], item["code"]) for item in body["errors"]]


async def versions_of(db: AsyncSession, task_id: uuid.UUID) -> list[DatasetVersion]:
    """Return every version of the dataset a task is bound to, by number."""
    await db.rollback()
    db.expire_all()
    bound = await db.scalar(select(Task.dataset_version_id).where(Task.id == task_id))
    dataset = select(DatasetVersion.dataset_id).where(DatasetVersion.id == bound)
    found = await db.scalars(
        select(DatasetVersion)
        .where(DatasetVersion.dataset_id == dataset.scalar_subquery())
        .order_by(DatasetVersion.version_no)
    )
    return list(found)


def dataset_files(root: Path) -> set[Path]:
    """Return the stored source files and supporting documents."""
    kept = (root / SOURCE_NAMESPACE, root / REVIEW_NAMESPACE)
    return {path for path in stored_files(root) if any(path.is_relative_to(d) for d in kept)}


async def state_of(db: AsyncSession, task_id: uuid.UUID, root: Path) -> dict[str, Any]:
    """Return everything a change of the source files may write.

    The whole task row, the number of configuration versions, the rows of the five dataset
    tables and the audit log, and the stored files.
    """
    counts = await dataset_counts(db)
    row = (await db.execute(select(Task.__table__).where(Task.__table__.c.id == task_id))).one()
    versions = await db.scalar(
        select(func.count())
        .select_from(TaskConfigVersion)
        .where(TaskConfigVersion.task_id == task_id)
    )
    events = await db.scalar(select(func.count()).select_from(AuditEvent))
    await db.rollback()
    return {
        "task": tuple(row),
        "configurations": versions,
        "audit": events,
        "files": dataset_files(root),
        **counts,
    }
