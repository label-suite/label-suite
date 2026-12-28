"""Deleting the content of replaced versions in tests, the way the worker does (#1295).

``Removals`` runs ``DatasetRemovalService`` on the worker's own kind of session, in a thread, and
looks at what is there of a version: its rows, its files and what the audit log says.
"""

import asyncio
import os
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from functools import cache
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from sqlalchemy import Engine, event, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.audit import AuditEvent
from app.core.clock import MonotonicClock
from app.core.db import create_sync_engine
from app.core.upload_storage import UploadStorage
from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import Task, TaskItemSearchText
from app.modules.task.service.dataset_removal import (
    DatasetRemovalService,
    RemovalOutcome,
    RemovalSweepOutcome,
)
from tests.conftest import BACKEND_DIR, make_test_database_settings

__all__ = [
    "DELETED_AT",
    "NOTHING_TO_REMOVE",
    "Below",
    "Removals",
    "Stopped",
    "Version",
    "below",
    "deletions",
    "jobs_run_here",
    "removals",
    "run_daily",
    "stopped",
    "undeletable",
    "version_row_of",
    "versions_of",
]

DELETED_AT = datetime(2026, 12, 25, 3, 0, tzinfo=UTC)
"""The time of a deletion in tests."""
NOTHING_TO_REMOVE = RemovalSweepOutcome(deleted=0, kept=0, failed=0, complete=True)
"""What the daily run says when no version may lose its content."""
WAIT_SECONDS = 50.0


@dataclass(frozen=True)
class Below:
    """How many rows there are below a version."""

    batches: int
    items: int
    protected: int
    texts: int

    @property
    def is_empty(self) -> bool:
        """Whether nothing is left."""
        return not (self.batches or self.items or self.protected or self.texts)


class Removals:
    """Runs deletions against the test database and the harness's upload directory.

    Attributes:
        engine: The worker's engine, to count or fail its statements.
    """

    def __init__(self, engine: Engine, root: Path) -> None:
        self.engine = engine
        self._storage = UploadStorage(root)

    async def remove(self, version_id: uuid.UUID) -> RemovalOutcome:
        """Delete the content of a version as the job after a change of the files does."""
        return await self.run(lambda service: service.remove(version_id))

    async def sweep(self) -> RemovalSweepOutcome:
        """Go through every version that may lose its content, as the daily job does."""
        return await self.run(lambda service: service.sweep(uuid.UUID(int=0)))

    async def run[T](
        self, work: Callable[[DatasetRemovalService], T], *, timer: MonotonicClock = time.monotonic
    ) -> T:
        """Do something with the service, in a thread and a session of its own."""

        def in_session() -> T:
            with Session(self.engine, expire_on_commit=False) as db:
                service = DatasetRemovalService(
                    db, self._storage, clock=lambda: DELETED_AT, timer=timer
                )
                return work(service)

        return await asyncio.to_thread(in_session)


@contextmanager
def removals(tmp_path: Path) -> Iterator[Removals]:
    """Yield the deletions of the harness app whose files are under ``tmp_path``."""
    engine = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        yield Removals(engine, tmp_path / "uploads")
    finally:
        engine.dispose()


@contextmanager
def jobs_run_here(app: FastAPI) -> Iterator[None]:
    """Run what the app sends to the queue in its own process, as the smallest deployment does."""
    app.state.celery_app.conf.task_always_eager = True
    try:
        yield
    finally:
        app.state.celery_app.conf.task_always_eager = False


@cache
def _daily_task() -> str:
    """Return the task beat runs every day, as the worker is assembled.

    ``app.worker`` reads the environment and listens to every task of its process, so it is
    imported in another one.
    """
    kept = {name: os.environ[name] for name in ("PATH", "HOME") if name in os.environ}
    script = "from app.worker import DAILY_JOBS; print(*(f'{j.name}={j.task}' for j in DAILY_JOBS))"
    found = subprocess.run(  # noqa: S603 - our own interpreter and a fixed script
        [sys.executable, "-c", script],
        env=kept,
        cwd=BACKEND_DIR,
        capture_output=True,
        text=True,
        check=True,
    )
    jobs = dict(each.split("=") for each in found.stdout.split())
    return jobs["remove_replaced_datasets"]


async def run_daily(app: FastAPI) -> None:
    """Run the daily job that deletes what is left, found the way beat finds it."""
    task = app.state.celery_app.tasks[_daily_task()]
    (await asyncio.to_thread(task.apply)).get()


async def below(db: AsyncSession, version_id: uuid.UUID) -> Below:
    """Count what is below a version, as committed now."""
    await db.rollback()
    batches = select(DatasetImportBatch.id).where(
        DatasetImportBatch.dataset_version_id == version_id
    )
    items = select(DatasetItem.id).where(DatasetItem.dataset_import_batch_id.in_(batches))
    private = select(DatasetItemPrivate.dataset_item_id).where(
        DatasetItemPrivate.dataset_item_id.in_(items)
    )
    texts = select(TaskItemSearchText.dataset_item_id).where(
        TaskItemSearchText.dataset_item_id.in_(items)
    )
    counts = [
        await db.scalar(select(func.count()).select_from(each.subquery())) or 0
        for each in (batches, items, private, texts)
    ]
    return Below(*counts)


async def deletions(db: AsyncSession, version_id: uuid.UUID) -> list[dict[str, Any]]:
    """Return what the audit log says of deletions of a version: everything but the time."""
    await db.rollback()
    found = await db.scalars(
        select(AuditEvent)
        .where(
            AuditEvent.action == "dataset_version.content_deleted",
            AuditEvent.target_id == str(version_id),
        )
        .order_by(AuditEvent.id)
    )
    return [
        {
            "actor": (event.actor_user_id, event.actor_role),
            "task": event.task_id,
            "target": event.target_type,
            "summary": event.payload_summary,
            "personal": event.pii_values,
        }
        for event in found
    ]


@dataclass(frozen=True)
class Version:
    """A version as it was when it was read; no later read changes it."""

    id: uuid.UUID
    dataset_id: uuid.UUID
    version_no: int
    state: str


async def versions_of(db: AsyncSession, task_id: uuid.UUID) -> list[Version]:
    """Return every version of the dataset a task is bound to, by number."""
    await db.rollback()
    of_task = select(Task.dataset_version_id).where(Task.id == task_id).scalar_subquery()
    dataset = select(DatasetVersion.dataset_id).where(DatasetVersion.id == of_task)
    columns = (
        DatasetVersion.id,
        DatasetVersion.dataset_id,
        DatasetVersion.version_no,
        DatasetVersion.state,
    )
    rows = await db.execute(
        select(*columns)
        .where(DatasetVersion.dataset_id == dataset.scalar_subquery())
        .order_by(DatasetVersion.version_no)
    )
    return [Version(*row) for row in rows]


async def version_row_of(db: AsyncSession, version_id: uuid.UUID) -> dict[str, Any]:
    """Return every column of a version as committed now."""
    await db.rollback()
    row = (
        await db.execute(
            select(DatasetVersion.__table__).where(DatasetVersion.__table__.c.id == version_id)
        )
    ).one()
    return dict(row._mapping)


class Stopped:
    """Stops a statement of a worker's engine that begins with ``start``.

    Attributes:
        go_on: Set it to let the deletion go on.
    """

    def __init__(self, start: str, number: int = 1) -> None:
        """Wait at the ``number``-th such statement."""
        self._start, self._left = start, number
        self._reached = threading.Event()
        self.go_on = threading.Event()

    def statement(self, *args: Any) -> None:
        """Wait in the thread the deletion runs in."""
        if self._reached.is_set() or not str(args[2]).lstrip().startswith(self._start):
            return
        self._left -= 1
        if self._left == 0:
            self._reached.set()
            assert self.go_on.wait(WAIT_SECONDS)

    async def reached(self) -> None:
        """Wait until the deletion stands there, with its transaction open."""
        assert await asyncio.to_thread(self._reached.wait, WAIT_SECONDS)


@contextmanager
def stopped(engine: Engine, start: str, number: int = 1) -> Iterator[Stopped]:
    """Stop one deletion inside the block; it goes on at the end at the latest."""
    stop = Stopped(start, number)
    event.listen(engine, "before_cursor_execute", stop.statement)
    try:
        yield stop
    finally:
        stop.go_on.set()
        event.remove(engine, "before_cursor_execute", stop.statement)


@contextmanager
def undeletable(root: Path, files: set[Path]) -> Iterator[None]:
    """Make the storage refuse these files: it does not go through a link."""
    moved = []
    for file in files:
        directory, elsewhere = file.parent, root / uuid.uuid4().hex
        directory.rename(elsewhere)
        directory.symlink_to(elsewhere, target_is_directory=True)
        moved.append((directory, elsewhere))
    try:
        yield
    finally:
        for directory, elsewhere in moved:
            directory.unlink()
            elsewhere.rename(directory)
