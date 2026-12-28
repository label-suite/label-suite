"""The daily clean-up of the exports (export-files system-design §每日清理).

Four steps share one time budget: exports still processing after an hour have failed, files whose
downloads have ended are deleted, records a year old go, and so do stored files nobody refers to.
A file is deleted before its record forgets it, so a run that stops in between is carried on the
next day, and a record is only deleted once its file is gone. Downloads never wait for any of
this. The bounds count what succeeded: whatever cannot be deleted is passed over, named in the
log by its export alone, and tried again tomorrow.
"""

import logging
import time
import uuid
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.upload_listing import StaleUploadBatch, UploadListing
from app.core.upload_storage import UploadStorage, UploadStorageError
from app.core.upload_sweep import StaleBatchSweeper, SweepPolicy
from app.modules.task.export_files import EXPORT_NAMESPACE, ExportFileStore
from app.modules.task.repository import (
    StoppedFile,
    TaskExportCleanupRepository,
    TaskExportRepository,
)

__all__ = ["ExportCleanupOutcome", "ExportCleanupPolicy", "TaskExportCleanupService"]

_log = logging.getLogger(__name__)


@dataclass(frozen=True)
class ExportCleanupPolicy:
    """The bounds of one run.

    Attributes:
        max_overdue: The most exports one run fails.
        max_files: The most files one run deletes whose downloads have ended.
        max_records: The most records one run deletes.
        max_unused: The most batches one run deletes that no record refers to.
        page_size: How many rows are read at a time, and deleted in one transaction.
        time_budget: When a run stops, well before the daily job's soft limit.
    """

    max_overdue: int = 500
    max_files: int = 500
    max_records: int = 5_000
    max_unused: int = 1_000
    page_size: int = 500
    time_budget: timedelta = timedelta(seconds=240)


@dataclass(frozen=True)
class ExportCleanupOutcome:
    """What one run did, in numbers.

    Attributes:
        overdue: Exports failed because their hour was over.
        files: Files deleted whose downloads had ended.
        records: Records deleted.
        orphans: Stored batches deleted that no record referred to.
        failed: Files, batches, or whole steps the storage failed on.
        complete: Whether nothing was left for the next run.
        error: The first error of the database, for the job to raise once this is logged.
    """

    overdue: int
    files: int
    records: int
    orphans: int
    failed: int
    complete: bool
    error: SQLAlchemyError | None = field(default=None, repr=False)


class TaskExportCleanupService:
    """Cleans up once; build a new one for every run.

    Args:
        db: The daily job's session; committed once per export.
        root: The root of the private storage.
        policy: The bounds of the run.
        clock: The current UTC time, read once.
        timer: Monotonic seconds that measure the time budget.
    """

    def __init__(
        self,
        db: Session,
        root: Path,
        *,
        policy: ExportCleanupPolicy | None = None,
        clock: Clock = utc_now,
        timer: MonotonicClock = time.monotonic,
    ) -> None:
        self._db = db
        self._root = root
        self._files = ExportFileStore(root)
        self._policy = policy or ExportCleanupPolicy()
        self._clock = clock
        self._timer = timer
        self._exports = TaskExportRepository(db)
        self._cleanup = TaskExportCleanupRepository(db)
        self._deadline = 0.0
        self._failed = 0
        self._complete = True
        self._error: SQLAlchemyError | None = None

    def run(self) -> ExportCleanupOutcome:
        """Do the four steps; a step that fails does not keep the others from being done."""
        now = self._clock()
        self._deadline = self._timer() + self._policy.time_budget.total_seconds()
        overdue = self._each(
            lambda after: self._cleanup.overdue(now, after, self._policy.page_size),
            lambda export_id: export_id,
            lambda export_id: self._exports.fail_overdue(export_id, now),
            self._policy.max_overdue,
        )
        files = 0
        if self._storage_works():
            files = self._each(
                lambda after: self._cleanup.stopped_files(now, after, self._policy.page_size),
                lambda file: file.export_id,
                self._delete_file,
                self._policy.max_files,
            )
        records = self._delete_records(now)
        orphans = self._delete_unused(now) if self._storage_works() else 0
        return ExportCleanupOutcome(
            overdue=overdue,
            files=files,
            records=records,
            orphans=orphans,
            failed=self._failed,
            complete=self._complete and not self._failed and self._error is None,
            error=self._error,
        )

    def _time_is_over(self) -> bool:
        return self._timer() >= self._deadline

    def _broken(self, error: SQLAlchemyError) -> None:
        """End a step the database failed; the first error is the one that is told."""
        self._db.rollback()
        self._error = self._error or error

    def _storage_works(self) -> bool:
        """Whether files can be deleted: a storage that is gone looks like one that is empty."""
        try:
            self._files.check_available()
        except UploadStorageError:
            self._failed += 1
            return False
        return True

    def _each[T](
        self,
        page: Callable[[uuid.UUID | None], Sequence[T]],
        key: Callable[[T], uuid.UUID],
        act: Callable[[T], bool],
        most: int,
    ) -> int:
        """Do ``act`` to every row in a transaction of its own; return how often it succeeded.

        Args:
            page: Reads the rows after an id, in the order of their ids.
            key: The id of a row.
            act: Changes one row and returns whether it did; without a commit.
            most: How often it may succeed.
        """
        done = 0
        after: uuid.UUID | None = None
        try:
            while True:
                rows = page(after)
                self._db.rollback()
                if not rows:
                    return done
                for row in rows:
                    if done >= most or self._time_is_over():
                        self._complete = False
                        return done
                    done += act(row)
                    self._db.commit()
                after = key(rows[-1])
        except SQLAlchemyError as error:
            self._broken(error)
            return done

    def _delete_file(self, file: StoppedFile) -> bool:
        """Delete the file, outside any transaction, then let its record forget it."""
        try:
            self._files.delete(file.task_id, file.ref)
        except UploadStorageError:
            self._failed += 1
            _log.warning("export %s file not deleted", file.export_id)
            return False
        return self._cleanup.clear_file(file)

    def _delete_records(self, now: datetime) -> int:
        done = 0
        try:
            while True:
                left = self._policy.max_records - done
                found = self._cleanup.forgotten(now, min(self._policy.page_size, max(left, 1)))
                if not found:
                    self._db.rollback()
                    return done
                if left < 1 or self._time_is_over():
                    self._db.rollback()
                    self._complete = False
                    return done
                done += self._cleanup.delete(found, now)
                self._db.commit()
        except SQLAlchemyError as error:
            self._broken(error)
            return done

    def _delete_unused(self, now: datetime) -> int:
        left = self._deadline - self._timer()
        if left <= 0:
            self._complete = False
            return 0
        sweeper = StaleBatchSweeper(
            storage=UploadStorage(self._root),
            listing=UploadListing(self._root),
            policy=SweepPolicy(
                max_deletes=self._policy.max_unused,
                page_size=self._policy.page_size,
                time_budget=timedelta(seconds=left),
            ),
            clock=lambda: now,
            timer=self._timer,
        )
        try:
            swept = sweeper.sweep((EXPORT_NAMESPACE,), self._references)
        except SQLAlchemyError as error:
            self._broken(error)
            return 0
        self._failed += swept.failed
        self._complete = self._complete and swept.complete
        return swept.deleted

    def _references(self, batches: Collection[StaleUploadBatch]) -> Collection[str]:
        """Return the files in these batches that an export refers to."""
        task_ids = {_task_id(each.owner_key) for each in batches}
        try:
            return self._cleanup.stored_refs(
                {each for each in task_ids if each is not None}, {each.batch for each in batches}
            )
        finally:
            self._db.rollback()


def _task_id(owner_key: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(hex=owner_key)
    except ValueError:
        return None
