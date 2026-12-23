"""Deleting stored dataset files that no batch refers to (system-design §沒人用的檔案).

A creation that loses its connection during the commit keeps its files, because the task may
exist; a process that stops while it copies leaves a batch that was never published. Both are
found here a day later. A reference is only ever written by the request that stored the file,
or copied from an existing one, so a batch that nobody refers to after 24 hours never will be
referred to: no list of candidates is needed, and every run starts from the beginning.
"""

import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.upload_listing import (
    MAX_ENTRY_BUDGET,
    StaleUploadBatch,
    UploadListCursor,
    UploadListing,
    UploadNamespace,
)
from app.core.upload_storage import UploadScope, UploadStorage, UploadStorageError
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
        self._storage = storage
        self._listing = listing
        self._policy = policy or OrphanFilePolicy()
        self._clock = clock
        self._timer = timer
        self._seen = self._deleted = self._failed = 0

    def sweep(self) -> OrphanFileOutcome:
        """Delete what nobody refers to, within the bounds; run once per instance.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The references could not be read; nothing of that
                page is deleted.
        """
        cutoff = self._clock() - self._policy.minimum_age
        deadline = self._timer() + self._policy.time_budget.total_seconds()
        complete = True
        for name in (SOURCE_NAMESPACE, REVIEW_NAMESPACE):
            position: UploadListCursor | None = None
            while True:
                if self._timer() >= deadline or self._deleted >= self._policy.max_deletes:
                    complete = False
                    break
                try:
                    page = self._listing.list_stale_batches(
                        UploadNamespace(name),
                        cutoff,
                        position,
                        self._policy.page_size,
                        MAX_ENTRY_BUDGET,
                    )
                except UploadStorageError:
                    self._failed += 1
                    complete = False
                    break
                left = self._delete_unused(name, page.items)
                if page.complete:
                    complete = complete and not left
                    break
                if page.resume_after is None or page.resume_after == position:
                    complete = False
                    break
                position = page.resume_after
        return OrphanFileOutcome(self._seen, self._deleted, self._failed, complete)

    def _delete_unused(self, namespace: str, batches: Sequence[StaleUploadBatch]) -> bool:
        """Delete the unused batches of a page; return whether the limit left one behind."""
        if not batches:
            return False
        owners = {batch.owner_key: _dataset_id(batch.owner_key) for batch in batches}
        try:
            keys = self._references.object_keys(
                {owner for owner in owners.values() if owner is not None}
            )
        finally:
            self._db.rollback()
        used = {key.partition("-")[0] for key in keys}
        for batch in batches:
            self._seen += 1
            if batch.batch in used:
                continue
            if self._deleted >= self._policy.max_deletes:
                return True
            try:
                self._storage.delete_batch(UploadScope(namespace, batch.owner_key), batch.batch)
            except UploadStorageError:
                self._failed += 1
            else:
                self._deleted += 1
        return False


def _dataset_id(owner_key: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(hex=owner_key)
    except ValueError:
        return None
