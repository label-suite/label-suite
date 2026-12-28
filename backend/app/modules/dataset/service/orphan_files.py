"""Deleting stored dataset files that no batch refers to (system-design §沒人用的檔案).

A creation that loses its connection during the commit keeps its files, because the task may
exist; a process that stops while it copies leaves a batch that was never published. Both are
found here a day later. ``StaleBatchSweeper`` goes through the files; which of them the datasets
refer to is said here.
"""

import time
import uuid
from collections.abc import Collection
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.upload_listing import StaleUploadBatch, UploadListing
from app.core.upload_storage import UploadStorage
from app.core.upload_sweep import StaleBatchSweeper, SweepPolicy
from app.modules.dataset.repository import StoredReferenceRepository
from app.modules.dataset.stored_files import REVIEW_NAMESPACE, SOURCE_NAMESPACE

__all__ = ["OrphanFileOutcome", "OrphanFilePolicy", "OrphanFileService"]


@dataclass(frozen=True)
class OrphanFilePolicy:
    """The bounds of one run.

    Attributes:
        minimum_age: How long after its last change a batch is left alone.
        max_deletes: The most batches one run deletes, over both namespaces.
        page_size: How many batches are compared with the database at a time.
        time_budget: When a run stops, well before the daily job's soft limit.
    """

    minimum_age: timedelta = timedelta(hours=24)
    max_deletes: int = 1_000
    page_size: int = 500
    time_budget: timedelta = timedelta(seconds=240)


@dataclass(frozen=True)
class OrphanFileOutcome:
    """What one run did, in numbers of batches; nothing tells which.

    Attributes:
        seen: Batches old enough to be looked at.
        deleted: Batches deleted.
        failed: Batches, or whole listings, the storage failed on; tried again tomorrow.
        complete: Both namespaces were listed to their end.
    """

    seen: int
    deleted: int
    failed: int
    complete: bool


class OrphanFileService:
    """Sweeps both dataset namespaces; it only reads the database.

    Args:
        db: The worker's session.
        storage: Deletes the batches.
        listing: Lists them, over the same storage root.
        policy: The bounds of a run.
        clock: The current time, read once per run (B13).
        timer: Monotonic seconds that measure the time budget.
    """

    def __init__(
        self,
        db: Session,
        *,
        storage: UploadStorage,
        listing: UploadListing,
        policy: OrphanFilePolicy | None = None,
        clock: Clock = utc_now,
        timer: MonotonicClock = time.monotonic,
    ) -> None:
        self._db = db
        self._references = StoredReferenceRepository(db)
        bounds = policy or OrphanFilePolicy()
        self._sweeper = StaleBatchSweeper(
            storage=storage,
            listing=listing,
            policy=SweepPolicy(
                minimum_age=bounds.minimum_age,
                max_deletes=bounds.max_deletes,
                page_size=bounds.page_size,
                time_budget=bounds.time_budget,
            ),
            clock=clock,
            timer=timer,
        )

    def sweep(self) -> OrphanFileOutcome:
        """Delete what nobody refers to, within the bounds; run once per instance.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The references could not be read; nothing of that
                page is deleted.
        """
        done = self._sweeper.sweep((SOURCE_NAMESPACE, REVIEW_NAMESPACE), self._object_keys)
        return OrphanFileOutcome(done.seen, done.deleted, done.failed, done.complete)

    def _object_keys(self, batches: Collection[StaleUploadBatch]) -> Collection[str]:
        owners = {_dataset_id(batch.owner_key) for batch in batches}
        try:
            return self._references.object_keys(
                {owner for owner in owners if owner is not None}, {each.batch for each in batches}
            )
        finally:
            self._db.rollback()


def _dataset_id(owner_key: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(hex=owner_key)
    except ValueError:
        return None
