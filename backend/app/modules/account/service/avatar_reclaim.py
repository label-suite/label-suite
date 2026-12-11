"""Daily reclamation of detached private avatar objects."""

import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import final

from sqlalchemy.orm import Session

from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.db import is_write_conflict
from app.core.upload_storage import UploadDeleteOutcome, UploadStorage, UploadStorageError
from app.modules.account.models import AccountAvatarReclaimCandidate
from app.modules.account.repository import (
    AvatarReclaimCursor,
    AvatarReclaimRepository,
)
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    SyncAccountWriteGate,
    SyncLockPause,
    sealed_service,
)
from app.modules.account.service.avatar import AvatarReference, avatar_scope

__all__ = ["AvatarReclaimOutcome", "AvatarReclaimPolicy", "AvatarReclaimService"]


@dataclass(frozen=True)
class AvatarReclaimPolicy:
    """Bounds candidate retention and one daily worker run.

    Attributes:
        retention: Minimum time after detachment before deletion.
        batch_size: Maximum candidates selected at once.
        time_budget: Maximum elapsed monotonic time before starting another candidate.

    Raises:
        ValueError: A duration or batch size is not positive.
    """

    retention: timedelta = timedelta(hours=24)
    batch_size: int = 500
    time_budget: timedelta = timedelta(seconds=240)

    def __post_init__(self) -> None:
        """Reject limits that cannot preserve the worker contract."""
        if self.retention <= timedelta(0):
            raise ValueError("retention must be positive")
        if self.batch_size < 1:
            raise ValueError("batch_size must be at least 1")
        if self.time_budget <= timedelta(0):
            raise ValueError("time_budget must be positive")

    def eligible_at(self, detached_at: datetime) -> datetime:
        """Return the earliest deletion time for a detachment.

        Args:
            detached_at: Time the profile transaction detached the object.

        Returns:
            ``detached_at`` plus the configured retention.
        """
        return detached_at + self.retention


@dataclass(frozen=True)
class AvatarReclaimOutcome:
    """Fixed counters safe to expose in the worker log.

    Attributes:
        processed: Candidates whose short transaction was attempted.
        deleted: Objects physically deleted.
        missing: Objects already absent.
        still_referenced: Candidates removed while their object stayed current.
        failed: Candidates retained after a storage, owner, or write conflict.
        batches: Non-empty candidate batches read.
        complete: Whether no due candidate remains and no candidate failed.
    """

    processed: int
    deleted: int
    missing: int
    still_referenced: int
    failed: int
    batches: int
    complete: bool


@dataclass
class _ReclaimCounts:
    processed: int = 0
    deleted: int = 0
    missing: int = 0
    still_referenced: int = 0
    failed: int = 0
    batches: int = 0

    def outcome(self, *, complete: bool) -> AvatarReclaimOutcome:
        return AvatarReclaimOutcome(
            processed=self.processed,
            deleted=self.deleted,
            missing=self.missing,
            still_referenced=self.still_referenced,
            failed=self.failed,
            batches=self.batches,
            complete=complete,
        )


@final
@sealed_service
class AvatarReclaimService:
    """Reclaim due avatar objects with one short transaction per candidate.

    Args:
        db: Worker sync session; this service commits or rolls it back per candidate.
        storage: Deployment's private upload storage.
        policy: Retention and run bounds; defaults to ``AvatarReclaimPolicy``.
        clock: Injectable wall clock that decides which candidates are due (B13).
        timer: Monotonic seconds that measure the time budget, so a wall-clock jump
            neither ends a run early nor lets it run past its budget.
        repository: Candidate data access over ``db``; constructed when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: Session,
        *,
        storage: UploadStorage,
        policy: AvatarReclaimPolicy | None = None,
        clock: Clock = utc_now,
        timer: MonotonicClock = time.monotonic,
        repository: AvatarReclaimRepository | None = None,
        pause: SyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._gate = SyncAccountWriteGate(db, pause=pause)
        self._storage = storage
        self._policy = policy or AvatarReclaimPolicy()
        self._clock = clock
        self._timer = timer
        self._repository = repository or AvatarReclaimRepository(db)

    def reclaim(self, *, deadline: float | None = None) -> AvatarReclaimOutcome:
        """Process committed, due candidates until none remain or time expires.

        Args:
            deadline: A shared stop point for the whole daily job, as a reading of this
                service's ``timer``; when omitted, the run stops at its starting reading
                plus ``AvatarReclaimPolicy.time_budget``.

        Returns:
            Fixed counters and whether the run completed without retained failures.

        Raises:
            Exception: An unexpected database or programming failure, after rolling
                back the candidate transaction. Confirmed write conflicts and storage
                failures are counted and retained for the next run instead.
        """
        started = self._clock()
        budget = self._policy.time_budget.total_seconds()
        stop = self._timer() + budget if deadline is None else deadline
        cursor: AvatarReclaimCursor | None = None
        counts = _ReclaimCounts()
        while not self._expired(stop):
            candidates = self._repository.due_batch(started, self._policy.batch_size, cursor)
            if not candidates:
                return self._finish(counts, complete=counts.failed == 0)
            counts.batches += 1
            for candidate in candidates:
                if self._expired(stop):
                    return self._finish(counts, complete=False)
                cursor = AvatarReclaimCursor(
                    eligible_at=candidate.eligible_at,
                    user_id=candidate.user_id,
                    object_key=candidate.object_key,
                )
                self._process(candidate, counts)
        return self._finish(counts, complete=False)

    def _process(
        self,
        candidate: AccountAvatarReclaimCandidate,
        counts: _ReclaimCounts,
    ) -> None:
        counts.processed += 1
        try:
            try:
                account = self._gate.enter(candidate.user_id, AccountRequirement(state="exists"))
            except AccountGateRefused:
                self._retain_failed(counts)
                return
            reference = AvatarReference.parse(account.user.avatar_url)
            if reference is not None and reference.object_key == candidate.object_key:
                self._repository.delete(account, candidate.object_key)
                self._db.commit()
                counts.still_referenced += 1
                return
            outcome = self._storage.delete(avatar_scope(candidate.user_id), candidate.object_key)
            self._repository.delete(account, candidate.object_key)
            self._db.commit()
            if outcome is UploadDeleteOutcome.DELETED:
                counts.deleted += 1
            else:
                counts.missing += 1
        except UploadStorageError:
            self._retain_failed(counts)
        except Exception as error:
            if is_write_conflict(error):
                self._retain_failed(counts)
                return
            self._db.rollback()
            raise

    def _retain_failed(self, counts: _ReclaimCounts) -> None:
        self._db.rollback()
        counts.failed += 1

    def _finish(self, counts: _ReclaimCounts, *, complete: bool) -> AvatarReclaimOutcome:
        self._db.rollback()
        return counts.outcome(complete=complete)

    def _expired(self, stop: float) -> bool:
        return self._timer() >= stop
