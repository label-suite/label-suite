"""Deleting old batches of private uploads that nobody refers to.

A process that stops between storing a file and committing the reference to it leaves a batch
behind, published or not. A reference is only written by whoever stored the file, or copied from
an existing one, so a batch that nobody refers to a day later never will be referred to: no list
of candidates is needed, and every run starts from the beginning. Which files are referred to is
the caller's to say. This runs in the daily jobs, it blocks and it never logs.
"""

import time
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from datetime import timedelta

from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.upload_listing import (
    MAX_ENTRY_BUDGET,
    MAX_LIST_LIMIT,
    StaleUploadBatch,
    UploadListCursor,
    UploadListing,
    UploadNamespace,
)
from app.core.upload_storage import (
    UploadScope,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)

__all__ = ["ReferenceReader", "StaleBatchSweeper", "SweepOutcome", "SweepPolicy"]

type ReferenceReader = Callable[[Sequence[StaleUploadBatch]], Collection[str]]
"""Returns the object keys in the given batches that are referred to now; more keys do no harm.

It ends its own transaction. An owner may have any number of files, so a reader that can asks for
those of the batches only."""

_LEAST_AGE = timedelta(hours=24)


@dataclass(frozen=True)
class SweepPolicy:
    """The bounds of one run.

    Attributes:
        minimum_age: How long after its last change a batch is left alone, a day at least.
        max_deletes: The most batches one run deletes, over all namespaces.
        page_size: How many batches are compared with the references at a time.
        time_budget: When a run stops, well before the daily job's soft limit.

    Raises:
        UploadValidationError: A bound is out of range.
    """

    minimum_age: timedelta = _LEAST_AGE
    max_deletes: int = 1_000
    page_size: int = 500
    time_budget: timedelta = timedelta(seconds=240)

    def __post_init__(self) -> None:
        """Refuse bounds that could delete a file in use or never end."""
        if (
            self.minimum_age < _LEAST_AGE
            or self.max_deletes < 1
            or not 1 <= self.page_size <= MAX_LIST_LIMIT
            or self.time_budget <= timedelta()
        ):
            raise UploadValidationError("invalid_sweep_policy")


@dataclass(frozen=True)
class SweepOutcome:
    """What one run did, in numbers of batches; nothing tells which.

    Attributes:
        seen: Batches old enough to be looked at.
        deleted: Batches deleted.
        failed: Batches, or whole listings, the storage failed on; tried again tomorrow.
        complete: Every namespace was listed to its end.
    """

    seen: int
    deleted: int
    failed: int
    complete: bool


class StaleBatchSweeper:
    """Goes through namespaces once and deletes what is old and not referred to.

    Args:
        storage: Deletes the batches.
        listing: Lists them, over the same storage root.
        policy: The bounds of a run.
        clock: The current time, read once per run (B13).
        timer: Monotonic seconds that measure the time budget.
    """

    def __init__(
        self,
        *,
        storage: UploadStorage,
        listing: UploadListing,
        policy: SweepPolicy | None = None,
        clock: Clock = utc_now,
        timer: MonotonicClock = time.monotonic,
    ) -> None:
        self._storage = storage
        self._listing = listing
        self._policy = policy or SweepPolicy()
        self._clock = clock
        self._timer = timer
        self._deadline = 0.0
        self._seen = self._deleted = self._failed = 0

    def sweep(self, namespaces: Sequence[str], references: ReferenceReader) -> SweepOutcome:
        """Delete what nobody refers to, within the bounds; run once per instance.

        A failure of the storage is counted and never raised.

        Args:
            namespaces: Where to look, one after the other.
            references: Asked once per page about its batches.

        Raises:
            Exception: Whatever ``references`` raises; nothing of that page is deleted.
        """
        cutoff = self._clock() - self._policy.minimum_age
        self._deadline = self._timer() + self._policy.time_budget.total_seconds()
        complete = True
        for name in namespaces:
            position: UploadListCursor | None = None
            while True:
                if self._is_over():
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
                left = self._delete_unused(name, page.items, references)
                if page.complete:
                    complete = complete and not left
                    break
                if page.resume_after is None or page.resume_after == position:
                    complete = False
                    break
                position = page.resume_after
        return SweepOutcome(self._seen, self._deleted, self._failed, complete)

    def _is_over(self) -> bool:
        """Return whether the run has used up its time or its deletions."""
        return self._timer() >= self._deadline or self._deleted >= self._policy.max_deletes

    def _delete_unused(
        self, namespace: str, batches: Sequence[StaleUploadBatch], references: ReferenceReader
    ) -> bool:
        """Delete the unused batches of a page; return whether a bound left one behind."""
        if not batches:
            return False
        keys = references(batches)
        used = {key.partition("-")[0] for key in keys}
        for batch in batches:
            self._seen += 1
            if batch.batch in used:
                continue
            if self._is_over():
                return True
            try:
                self._storage.delete_batch(UploadScope(namespace, batch.owner_key), batch.batch)
            except UploadStorageError:
                self._failed += 1
            else:
                self._deleted += 1
        return False
