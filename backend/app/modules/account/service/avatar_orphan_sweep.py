"""Daily discovery of unreferenced profile-avatar objects that have no candidate yet.

The sweep walks the ``profile-avatar`` namespace from a persisted position and only
records first confirmations as ordinary reclaim candidates; deletion stays with
``AvatarReclaimService`` and its 24-hour retention and pre-delete recheck.
"""

import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, final

from sqlalchemy.orm import Session

from app.core.clock import Clock, MonotonicClock, utc_now
from app.core.db import is_write_conflict
from app.core.upload_listing import (
    MAX_ENTRY_BUDGET,
    MAX_LIST_LIMIT,
    StoredUploadObject,
    UploadListCursor,
    UploadListing,
    UploadNamespace,
)
from app.core.upload_storage import UploadStorageError
from app.modules.account.repository import AvatarOrphanSweepRepository
from app.modules.account.service.account_gate import (
    AccountGateRefused,
    AccountRequirement,
    SyncAccountWriteGate,
    SyncLockPause,
    sealed_service,
)
from app.modules.account.service.avatar import AvatarReference
from app.modules.account.service.avatar_reclaim import AvatarReclaimPolicy

__all__ = ["AvatarOrphanSweepOutcome", "AvatarOrphanSweepPolicy", "AvatarOrphanSweepService"]

_NAMESPACE = UploadNamespace("profile-avatar")
_Kind = Literal["referenced", "confirmed", "unknown_owner"]


@dataclass(frozen=True)
class AvatarOrphanSweepPolicy:
    """Bounds on how much one sweep run lists and classifies (B14).

    Attributes:
        page_size: ``limit`` of each listing call; at most ``MAX_LIST_LIMIT``.
        max_objects: Objects one run classifies at most.
        page_entry_budget: ``entry_budget`` of each listing call; at most
            ``MAX_ENTRY_BUDGET``.
        max_entries: Directory entries all listing calls of one run read at most.

    Raises:
        ValueError: A limit is not a positive integer or exceeds the listing interface.
    """

    page_size: int = 500
    max_objects: int = 20_000
    page_entry_budget: int = 200_000
    max_entries: int = 2_000_000

    def __post_init__(self) -> None:
        """Reject limits that the listing interface or B14 cannot honour."""
        ceilings = {
            "page_size": MAX_LIST_LIMIT,
            "max_objects": None,
            "page_entry_budget": MAX_ENTRY_BUDGET,
            "max_entries": None,
        }
        for name, ceiling in ceilings.items():
            value = getattr(self, name)
            if (
                isinstance(value, bool)
                or not isinstance(value, int)
                or value < 1
                or (ceiling is not None and value > ceiling)
            ):
                raise ValueError(f"{name} must be a positive integer within its ceiling")


@dataclass(frozen=True)
class AvatarOrphanSweepOutcome:
    """Fixed counters safe to expose in the worker log.

    Attributes:
        processed: Objects whose classification committed; the sum of the next three.
        referenced: Objects still current, for which only the position moved.
        confirmed: Objects confirmed unreferenced, whether the candidate was new or not.
        unknown_owner: Objects whose owner is not an account id or has no account row.
        pages: Non-empty listing pages read.
        failed: 1 when a listing failure, an oversized directory or a write conflict
            stopped the run, otherwise 0.
        complete: Whether this run reached the end of a cycle and recorded it.
    """

    processed: int
    referenced: int
    confirmed: int
    unknown_owner: int
    pages: int
    failed: int
    complete: bool


@dataclass
class _Counts:
    referenced: int = 0
    confirmed: int = 0
    unknown_owner: int = 0
    pages: int = 0
    failed: int = 0

    @property
    def processed(self) -> int:
        return self.referenced + self.confirmed + self.unknown_owner

    def record(self, kind: _Kind) -> None:
        if kind == "referenced":
            self.referenced += 1
        elif kind == "confirmed":
            self.confirmed += 1
        else:
            self.unknown_owner += 1

    def outcome(self, *, complete: bool) -> AvatarOrphanSweepOutcome:
        return AvatarOrphanSweepOutcome(
            self.processed,
            self.referenced,
            self.confirmed,
            self.unknown_owner,
            self.pages,
            self.failed,
            complete,
        )


class _Stop(Exception):
    """The run stops at its last committed position."""


def _account_id(owner_key: str) -> uuid.UUID | None:
    if len(owner_key) != 32 or owner_key.strip("0123456789abcdef"):
        return None
    return uuid.UUID(hex=owner_key)


@final
@sealed_service
class AvatarOrphanSweepService:
    """Confirm unreferenced avatar objects, one short transaction per object.

    Args:
        db: Worker sync session; this service commits or rolls it back per object.
        listing: Bounded listing over the deployment's private upload root.
        policy: Run bounds; defaults to ``AvatarOrphanSweepPolicy``.
        clock: Injectable wall clock for the cycle, cursor and confirmation times (B13).
        timer: Monotonic seconds that the shared deadline is measured against, so a
            wall-clock jump neither ends a run early nor lets it run past its budget.
        repository: Cursor and candidate access over ``db``; constructed when omitted.
        pause: A test hook the real row lock calls at its fixed points
            (testing-agent-rules T6); never passed in production.
    """

    def __init__(
        self,
        db: Session,
        *,
        listing: UploadListing,
        policy: AvatarOrphanSweepPolicy | None = None,
        clock: Clock = utc_now,
        timer: MonotonicClock = time.monotonic,
        repository: AvatarOrphanSweepRepository | None = None,
        pause: SyncLockPause | None = None,
    ) -> None:
        self._db = db
        self._listing = listing
        self._policy = policy or AvatarOrphanSweepPolicy()
        self._clock = clock
        self._timer = timer
        self._repository = repository or AvatarOrphanSweepRepository(db)
        self._gate = SyncAccountWriteGate(db, pause=pause)
        self._retention = AvatarReclaimPolicy()

    def sweep(self, deadline: float) -> AvatarOrphanSweepOutcome:
        """Continue the scan cycle until it ends, a bound is reached, or it must stop.

        Args:
            deadline: No listing call or object starts once this service's ``timer``
                reads this value or more.

        Returns:
            Fixed counters; ``complete`` only when this run recorded the end of a cycle.

        Raises:
            Exception: An unexpected database or programming failure, after rolling back
                the current transaction. Listing failures, oversized directories, write
                conflicts and moved cursors are counted in ``failed`` instead.
        """
        counts = _Counts()
        try:
            if self._timer() >= deadline:
                return counts.outcome(complete=False)
            position = self._resume()
            return counts.outcome(complete=self._walk(position, deadline, counts))
        except _Stop:
            counts.failed = 1
            return counts.outcome(complete=False)
        finally:
            self._db.rollback()

    def _resume(self) -> UploadListCursor | None:
        row = self._repository.load_cursor()
        if row is not None and row.last_completed_at is None:
            if row.owner_key is None or row.object_key is None:
                return None
            return UploadListCursor(row.owner_key, row.object_key)
        completed_at = None if row is None else row.last_completed_at
        self._commit(lambda: self._repository.start_cycle(completed_at, self._clock()))
        return None

    def _walk(self, position: UploadListCursor | None, deadline: float, counts: _Counts) -> bool:
        policy, entries = self._policy, 0
        while (
            self._timer() < deadline
            and counts.processed < policy.max_objects
            and entries < policy.max_entries
        ):
            budget = min(policy.page_entry_budget, policy.max_entries - entries)
            limit = min(policy.page_size, policy.max_objects - counts.processed)
            try:
                page = self._listing.list_page(_NAMESPACE, position, limit, budget)
            except UploadStorageError:
                raise _Stop from None
            entries += budget
            counts.pages += bool(page.items)
            for item in page.items:
                if self._timer() >= deadline or counts.processed >= policy.max_objects:
                    return False
                position = self._classify(item, position, counts)
            if page.complete:
                self._commit(self._write_completion(position))
                return True
            if page.resume_after is None:
                if budget == policy.page_entry_budget:
                    raise _Stop
                return False
            if page.resume_after != position:
                self._commit(self._write_advance(position, page.resume_after))
                position = page.resume_after
        return False

    def _write_completion(self, previous: UploadListCursor | None) -> Callable[[], bool]:
        return lambda: self._repository.complete_cycle(previous, self._clock())

    def _write_advance(
        self, previous: UploadListCursor | None, current: UploadListCursor
    ) -> Callable[[], bool]:
        return lambda: self._repository.advance_cursor(previous, current, self._clock())

    def _classify(
        self, item: StoredUploadObject, previous: UploadListCursor | None, counts: _Counts
    ) -> UploadListCursor:
        current = UploadListCursor(item.owner_key, item.object_key)
        kinds: list[_Kind] = []

        def write() -> bool:
            now = self._clock()
            kinds.append(self._judge(item, now))
            return self._repository.advance_cursor(previous, current, now)

        self._commit(write)
        counts.record(kinds[-1])
        return current

    def _judge(self, item: StoredUploadObject, now: datetime) -> _Kind:
        user_id = _account_id(item.owner_key)
        if user_id is None:
            return "unknown_owner"
        try:
            account = self._gate.enter(user_id, AccountRequirement(state="exists"))
        except AccountGateRefused:
            return "unknown_owner"
        reference = AvatarReference.parse(account.user.avatar_url)
        if reference is not None and reference.object_key == item.object_key:
            return "referenced"
        self._repository.insert_candidate_if_absent(
            account, item.object_key, now, self._retention.eligible_at(now)
        )
        return "confirmed"

    def _commit(self, write: Callable[[], bool]) -> None:
        try:
            if not write():
                self._db.rollback()
                raise _Stop
            self._db.commit()
        except _Stop:
            raise
        except Exception as error:
            self._db.rollback()
            if is_write_conflict(error):
                raise _Stop from None
            raise
