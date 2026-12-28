"""Deleting what a change of the source files leaves behind (#1295 system-design §先後與失敗).

A draft that got other files is only ever bound to the new version. When no run used the old one,
nobody can read it any more, so its content goes: first the rows, then the files, and only then
the commit. Whatever fails, the version is still sealed and the daily run does it all again.

The request that changed the files only sends a message. Nothing that happens to it can change
the answer: the change is committed by then.
"""

import asyncio
import enum
import logging
import time
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from celery import Celery
from celery.exceptions import SoftTimeLimitExceeded
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.celery_app import QUEUE_DEFAULT, QUEUE_ERRORS
from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.upload_storage import UploadStorage, UploadStorageError
from app.modules.dataset.service import (
    DatasetContentLeftError,
    ReplacedVersionService,
    VersionUsage,
)
from app.modules.task.iaa_calculation import exc_type_name
from app.modules.task.repository.dataset_usage import dataset_usage
from app.modules.task.repository.search_texts import UnusedSearchTextRepository

__all__ = [
    "REMOVAL_ERRORS",
    "REMOVAL_LOGGER_NAME",
    "REMOVE_REPLACED_DATASET_TASK",
    "DatasetRemovalSender",
    "DatasetRemovalService",
    "RemovalOutcome",
    "RemovalResult",
    "RemovalSweepOutcome",
    "removal_reason",
]

REMOVE_REPLACED_DATASET_TASK = "app.modules.task.tasks.remove_replaced_dataset"
"""The registered name of the job after a change of the files."""

REMOVAL_LOGGER_NAME = "app.modules.task.dataset_removal"
"""Its lines hold a version's identifier, an outcome and the type of an error, never a file, a
column, a value, a path, a count of rows or what an exception says (Hard Rule 6)."""

REMOVAL_ERRORS = (
    SQLAlchemyError,
    UploadStorageError,
    DatasetContentLeftError,
    SoftTimeLimitExceeded,
)
"""What a deletion may fail with; the version stays and the next day's run tries again."""

_TEXTS_AT_ONCE = 10_000
"""How many search texts go in one transaction; a record has one for each settings version."""

_PAUSE_SECONDS = 0.12
"""How long the lock is free after each: whoever waits for SQLite asks every 0.1 seconds."""

_PAGE = 100
"""How many versions one query of the daily run returns."""

_SWEEP_TIME = timedelta(seconds=170)
"""How long the daily run starts another version: the last one may wait 60 seconds for a lock and
work for 50, and still ends before the job's hard limit of 300."""

_log = logging.getLogger(REMOVAL_LOGGER_NAME)


def removal_reason(error: BaseException) -> str:
    """Return the fixed word a log line gives for one of ``REMOVAL_ERRORS``."""
    if isinstance(error, UploadStorageError):
        return "storage"
    if isinstance(error, DatasetContentLeftError):
        return "leftover"
    return "timeout" if isinstance(error, SoftTimeLimitExceeded) else "database"


class RemovalResult(enum.StrEnum):
    """What became of a version."""

    DELETED = "deleted"
    KEPT = "kept"


@dataclass(frozen=True)
class RemovalOutcome:
    """What one deletion did.

    Attributes:
        result: Whether the content is gone or the version stays.
        files: How many stored files were deleted.
    """

    result: RemovalResult
    files: int = 0


@dataclass(frozen=True)
class RemovalSweepOutcome:
    """What one daily run did, in numbers of versions; nothing tells which.

    Attributes:
        deleted: Versions whose content is gone now.
        kept: Versions somebody else dealt with in the meantime.
        failed: Versions that stay until the next day.
        complete: Whether every version was tried.
    """

    deleted: int
    kept: int
    failed: int
    complete: bool


class DatasetRemovalService:
    """Deletes the content of replaced versions; owns the transaction of each.

    Args:
        db: The worker's session.
        storage: Where the source files and the supporting documents are.
        clock: Returns the current UTC time; tests set it.
        timer: Monotonic seconds that measure the time of a daily run.
    """

    def __init__(
        self,
        db: Session,
        storage: UploadStorage,
        *,
        clock: Clock = utc_now,
        timer: MonotonicClock = time.monotonic,
    ) -> None:
        self._db = db
        self._storage = storage
        self._clock = clock
        self._timer = timer
        self._versions = ReplacedVersionService(db, VersionUsage(*dataset_usage()))
        self._texts = UnusedSearchTextRepository(db)

    def remove(self, version_id: uuid.UUID) -> RemovalOutcome:
        """Delete the content of a version if it was replaced and no run used it.

        The search texts go first, some at a time and each time committed, because all at once
        they would hold SQLite's write lock for too long; they can be made again. Then everything
        else goes in one transaction. The rows go before the files, because then the database has
        already agreed. The commit comes last: a version that says it has no content has none, not
        even a file.

        Args:
            version_id: The version; every condition is looked at again.

        Returns:
            What became of it. A version that stays was not changed at all.

        Raises:
            DatasetContentLeftError, UploadStorageError, sqlalchemy.exc.SQLAlchemyError: It
                failed and was rolled back; the version is sealed and has all of its rows, but
                some of its search texts and files may be gone. Doing it again is safe and
                finishes it.
        """
        try:
            self._delete_texts(version_id)
            files = self._versions.delete_content(version_id, self._clock())
            if files is None:
                self._db.rollback()
                return RemovalOutcome(RemovalResult.KEPT)
            files.delete(self._storage)
            self._db.commit()
        except BaseException:
            self._db.rollback()
            raise
        return RemovalOutcome(RemovalResult.DELETED, files.count)

    def _delete_texts(self, version_id: uuid.UUID) -> None:
        """Delete and commit the search texts of a version whose content may go.

        One that is prepared meanwhile goes with its item, through the foreign key.
        """
        parts = self._versions.items_in_parts(version_id, _TEXTS_AT_ONCE)
        self._db.rollback()
        for items in parts:
            while self._texts.delete_of(items, _TEXTS_AT_ONCE):
                self._db.commit()
                time.sleep(_PAUSE_SECONDS)
            self._db.rollback()

    def sweep(self, start: uuid.UUID) -> RemovalSweepOutcome:
        """Delete the content of every version that was left, once round from ``start``.

        Each version is a transaction of its own and is tried once. One that fails does not
        stop the others, and because every run starts elsewhere, some that always fail slowly
        cannot keep the rest from their turn.

        Args:
            start: The run goes from the version after this identifier to the last one, and then
                from the first one up to it.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The versions could not be listed.
        """
        deadline = self._timer() + _SWEEP_TIME.total_seconds()
        counts = dict.fromkeys((*RemovalResult, "failed"), 0)
        complete = True
        for version_id in self._round(start):
            if self._timer() >= deadline:
                complete = False
                break
            try:
                counts[self.remove(version_id).result] += 1
            except SoftTimeLimitExceeded:
                counts["failed"] += 1
                complete = False
                break
            except REMOVAL_ERRORS:
                counts["failed"] += 1
        return RemovalSweepOutcome(
            counts[RemovalResult.DELETED], counts[RemovalResult.KEPT], counts["failed"], complete
        )

    def _round(self, start: uuid.UUID) -> Iterator[uuid.UUID]:
        """Yield every candidate once; no transaction is open while one is dealt with."""
        halves: tuple[tuple[uuid.UUID | None, uuid.UUID | None], ...] = (
            (start, None),
            (None, start),
        )
        for first, through in halves:
            after = first
            while found := self._versions.candidates(after=after, through=through, limit=_PAGE):
                self._db.rollback()
                yield from found
                after = found[-1]
            self._db.rollback()


class DatasetRemovalSender:
    """Sends the job that deletes what a change of the files left; call it after the commit.

    Args:
        celery_app: The app the job is published through. With ``task_always_eager`` it runs in
            this process, and the caller waits for it.
    """

    def __init__(self, celery_app: Celery) -> None:
        self._celery = celery_app

    async def send(self, version_id: uuid.UUID) -> None:
        """Send the version a task was bound to before; a refusing queue is only logged.

        Side effects:
            One message with the identifier alone. When the queue does not take it, one
            ``WARNING`` line, and the daily run finds the version by itself.
        """
        task = self._celery.tasks[REMOVE_REPLACED_DATASET_TASK]
        options: dict[str, Any] = {"args": (str(version_id),), "queue": QUEUE_DEFAULT}
        try:
            # Publishing blocks for seconds when nobody answers, and an eager job for longer.
            await asyncio.to_thread(task.apply_async, **options)
        except QUEUE_ERRORS as error:
            _log.warning(
                "datasetRemoval version=%s outcome=queue_unavailable excType=%s",
                version_id,
                exc_type_name(error),
            )
