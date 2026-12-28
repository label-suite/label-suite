"""Exports in every state, with real files, for the tests of keeping and downloading them (#769).

``export_task`` writes a task with two project leaders and one published run. ``add_export``
writes the record an export has in a given state, its file through the real store, without the
services under test. The changes of a member and of the task are written straight to the
database: member management does the same, and nothing on the platform archives such a task yet.
"""

import re
import uuid
from collections.abc import AsyncIterator, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
from fastapi import FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.audit import AuditActor, AuditEvent
from app.core.auth import Principal
from app.core.authz import AccessGrant
from app.core.clock import utc_now
from app.core.permissions import PermissionKey, TaskRole
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import ExportContent, ExportRequest, expiry_of
from app.modules.task.models import (
    MembershipStatus,
    Task,
    TaskExport,
    TaskExportRun,
    TaskMembership,
)
from tests.factories.accounts import add_user
from tests.factories.tasks import add_membership, add_task
from tests.support.annotation_work import add_run
from tests.support.browser import Browser

__all__ = [
    "BODY",
    "NAME",
    "ExportOwner",
    "ExportTask",
    "EXPORT_KEY",
    "Shape",
    "add_export",
    "add_leader",
    "app_files",
    "archive",
    "audits",
    "content_of",
    "export_path",
    "export_task",
    "fetch",
    "exports",
    "grant_of",
    "make_safe",
    "make_unsafe",
    "private_root",
    "record",
    "request_of",
    "session_of",
    "shape",
    "signed_in",
    "set_member",
    "stored",
    "unarchive",
]

BODY = b'{"rows": [{"annotation": "CANARY-content"}]}'
"""The bytes of an export; the marker must turn up in the body of a download only."""

EXPORT_KEY = "dataset.export"
"""The permission a download needs, as the matrix stores it."""

NAME = "T-001-json-20270101.json"


@dataclass(frozen=True)
class ExportOwner:
    """A task and the project leader who exports it."""

    task_id: uuid.UUID
    leader: uuid.UUID


@dataclass(frozen=True)
class ExportTask(ExportOwner):
    """A task to export: ``leader`` exports, ``other`` leads it as well, and one run."""

    other: uuid.UUID
    run_id: uuid.UUID
    cycle_id: uuid.UUID

    @property
    def actor(self) -> AuditActor:
        """The leader as whoever stores an export names him."""
        return AuditActor.user(self.leader, "user")


async def add_leader(
    db: AsyncSession, task_id: uuid.UUID, email: str, role: TaskRole = "project_leader"
) -> uuid.UUID:
    """Write an account with an active role in the task; return the account."""
    user = await add_user(db, email=email)
    await add_membership(db, task_id=task_id, user_id=user.id, task_role=role)
    return user.id


async def export_task(db: AsyncSession, name: str = "one") -> ExportTask:
    """Write a task in its trial run with two project leaders."""
    leader = await add_user(db, email=f"leader-{name}@example.com")
    task = await add_task(db, created_by=leader.id, status="dry_run_in_progress")
    await add_membership(db, task_id=task.id, user_id=leader.id, task_role="project_leader")
    other = await add_leader(db, task.id, f"other-{name}@example.com")
    run = await add_run(db, task.id)
    return ExportTask(task.id, leader.id, other, run.run_id, run.cycle_id)


def private_root(tmp_path: Path) -> Path:
    """Make an empty private storage root."""
    root = tmp_path / "uploads"
    root.mkdir(mode=0o700, exist_ok=True)
    return root


def make_unsafe(root: Path) -> None:
    """Let others read the storage, which it then refuses to work with."""
    root.chmod(0o755)


def make_safe(root: Path) -> None:
    """Make the storage private again."""
    root.chmod(0o700)


def stored(root: Path) -> list[Path]:
    """Return every file in the storage, published or not."""
    return sorted(path for path in root.rglob("*") if path.is_file())


@asynccontextmanager
async def session_of(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Open a session of its own, as a request has."""
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        yield session


def grant_of(
    task: ExportTask,
    *,
    user_id: uuid.UUID | None = None,
    key: PermissionKey = PermissionKey.DATASET_EXPORT,
) -> AccessGrant:
    """Return what the authorization hands the service once a leader passed it."""
    leader = frozenset[TaskRole]({"project_leader"})
    return AccessGrant(
        principal=Principal(user_id=user_id or task.leader, session_id=uuid.uuid4(), role="user"),
        key=key,
        task_id=task.task_id,
        task_roles=leader,
        effective_roles=frozenset[str](leader),
        acting_role=None,
        matrix_version=1,
    )


def request_of(task: ExportTask, **changes: Any) -> ExportRequest:
    """Return a valid request for the task's run, with ``changes``."""
    values: dict[str, Any] = {
        "idempotency_key": uuid.uuid4(),
        "is_background": False,
        "export_format": "json",
        "export_format_version": 1,
        "conditions_version": 1,
        "conditions_snapshot": {"zeta": 1.0, "alpha": "CANARY-文字"},
        "export_type": "all",
        "scope_type": "task",
        "run_ids": (task.run_id,),
    }
    return ExportRequest(**(values | changes))


def content_of(*chunks: bytes, **changes: Any) -> ExportContent:
    """Return what a producer hands over: ``BODY`` unless ``chunks`` are given, one row."""
    values: dict[str, Any] = {
        "file_name": NAME,
        "exported_at": utc_now(),
        "chunks": iter(chunks or (BODY,)),
        "row_count": lambda: 1,
    }
    return ExportContent(**(values | changes))


async def add_export(
    db: AsyncSession,
    task: ExportOwner,
    files: ExportFileStore | None = None,
    *,
    at: datetime | None = None,
    failure_code: str | None = None,
    source_deleted: bool = False,
    is_background: bool = False,
    requested_by: uuid.UUID | None = None,
    body: bytes = BODY,
) -> uuid.UUID:
    """Write an export: ready with ``files``, failed with a code, otherwise processing.

    Args:
        db: The session; committed.
        task: The task, whose run the export covers if it has one. Its leader asked for the
            export unless ``requested_by`` is given.
        files: Where the file goes.
        at: When it was asked for, and exported if it was; a minute ago when omitted.
        failure_code: Why it failed.
        source_deleted: Whether a deleted source has ended its downloads.
        is_background: Whether a background job makes it.
        requested_by: Who asked for it.
        body: The bytes of the file.
    """
    moment = utc_now() - timedelta(minutes=1) if at is None else at
    file: dict[str, Any] = {}
    status = "processing" if failure_code is None else "failed"
    if files is not None:
        written = files.write(task.task_id, NAME, [body])
        written.batch.retain()
        status = "ready"
        file = {
            "exported_at": moment,
            "row_count": 1,
            "original_filename": NAME,
            "artifact_ref": written.ref,
            "artifact_sha256": written.sha256,
            "artifact_size_bytes": written.size,
            "expires_at": expiry_of(moment),
        }
    export_id = uuid.uuid4()
    db.add(
        TaskExport(
            id=export_id,
            task_id=task.task_id,
            requested_by_user_id=requested_by or task.leader,
            requested_at=moment,
            completed_at=None if status == "processing" else moment,
            status=status,
            is_background=is_background,
            export_format="json",
            export_format_version=1,
            conditions_version=1,
            conditions_snapshot={"note": "CANARY-conditions"},
            scope_type="task",
            export_type="all",
            request_idempotency_key=uuid.uuid4(),
            request_digest="d" * 64,
            source_deleted_at=moment if source_deleted else None,
            failure_code=failure_code,
            **file,
        )
    )
    await db.flush()
    if isinstance(task, ExportTask):
        covered = {"run_id": task.run_id, "task_id": task.task_id, "position": 1}
        db.add(TaskExportRun(export_id=export_id, **covered))
    await db.commit()
    return export_id


async def record(db: AsyncSession, export_id: uuid.UUID) -> dict[str, Any]:
    """Return every column of a record, read anew."""
    columns = TaskExport.__table__.c
    row = (await db.execute(select(*columns).where(columns.id == export_id))).one()
    await db.rollback()
    return dict(row._mapping)


async def exports(db: AsyncSession) -> list[uuid.UUID]:
    """Return every export there is."""
    found = list(await db.scalars(select(TaskExport.id)))
    await db.rollback()
    return found


async def audits(db: AsyncSession) -> list[tuple[str, uuid.UUID | None, dict[str, Any]]]:
    """Return the action, the actor and the details of every audit record of an export."""
    rows = await db.execute(
        select(AuditEvent.action, AuditEvent.actor_user_id, AuditEvent.payload_summary)
        .where(AuditEvent.target_type == "task_export")
        .order_by(AuditEvent.id)
    )
    found = [(row.action, row.actor_user_id, dict(row.payload_summary)) for row in rows]
    await db.rollback()
    assert all(set(summary) == {"changes", "details"} for _, _, summary in found)
    assert all(summary["changes"] == {} for _, _, summary in found)
    return [(action, actor, summary["details"]) for action, actor, summary in found]


async def set_member(
    db: AsyncSession,
    task: ExportTask,
    user_id: uuid.UUID,
    status: MembershipStatus,
    *,
    roles: Sequence[TaskRole] = ("project_leader",),
) -> None:
    """Give the account's rows of these roles a status: disabled, removed or active again."""
    await db.execute(
        update(TaskMembership)
        .where(
            TaskMembership.task_id == task.task_id,
            TaskMembership.user_id == user_id,
            TaskMembership.task_role.in_(roles),
        )
        .values(membership_status=status)
    )
    await db.commit()


async def _set_archived(
    db: AsyncSession, task: ExportTask, at: datetime | None, by: uuid.UUID | None
) -> None:
    await db.execute(
        update(Task).where(Task.id == task.task_id).values(archived_at=at, archived_by_user_id=by)
    )
    await db.commit()


async def archive(db: AsyncSession, task: ExportTask) -> None:
    """Archive the task, whatever its status is."""
    await _set_archived(db, task, utc_now(), task.other)


async def unarchive(db: AsyncSession, task: ExportTask) -> None:
    """Take the task out of the archive."""
    await _set_archived(db, task, None, None)


def export_path(task_id: uuid.UUID | str, export_id: uuid.UUID | str) -> str:
    """The path of ``getTaskExportFile``."""
    return f"/api/v1/tasks/{task_id}/task-export-files/{export_id}"


def app_files(app: FastAPI) -> ExportFileStore:
    """Return a store over the storage of the app, its root made if it is not there yet."""
    root: Path = app.state.settings.upload_storage_root
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return ExportFileStore(root)


async def signed_in(client: httpx.AsyncClient, email: str) -> Browser:
    """Sign an account of ``export_task`` or ``add_leader`` in through the real login."""
    browser = Browser(client)
    assert (await browser.sign_in(email)).status_code == 201
    return browser


async def fetch(
    browser: Browser, task: ExportTask, export_id: uuid.UUID | str, language: str = "en"
) -> httpx.Response:
    """Download an export of the task."""
    return await browser.request(
        "GET", export_path(task.task_id, export_id), headers={"Accept-Language": language}
    )


type Shape = tuple[int, tuple[tuple[str, str], ...], bytes]
"""Everything somebody can see of a response, but for its trace and its time."""


def shape(response: httpx.Response) -> Shape:
    """Return the status, every header and the bytes, with only the trace and the time replaced."""
    trace = response.headers["X-Correlation-ID"]
    headers = tuple(
        (name, "TRACE" if value == trace else value)
        for name, value in response.headers.multi_items()
    )
    body = response.content.replace(trace.encode(), b"TRACE")
    return response.status_code, headers, re.sub(rb'"timestamp":"[^"]+"', b'"timestamp":""', body)
