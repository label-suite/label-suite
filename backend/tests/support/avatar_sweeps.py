"""A worker-side harness for the profile-avatar orphan sweep integration tests.

It stores published objects under any owner segment, runs the sweep or the whole daily
avatar job on the worker's sync session with an injected wall clock and monotonic timer,
and reads candidates and the persisted scan position back. The timer defaults to a frozen
reading, so the shared budget only runs out when a test makes it. Nothing in ``app`` is
patched: listings, policies and repositories reach the services through their
constructors.
"""

import os
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from io import BytesIO
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.core.clock import Clock, MonotonicClock
from app.core.upload_listing import ScanDirectory, UploadListCursor, UploadListing
from app.core.upload_storage import UploadScope, UploadStorage
from app.modules.account.models import AccountAvatarReclaimCandidate
from app.modules.account.models.avatar_reclaims import AccountAvatarOrphanScanCursor
from app.modules.account.repository.account_lock import SyncAccountRowLock
from app.modules.account.repository.avatar_orphan_sweeps import AvatarOrphanSweepRepository
from app.modules.account.service.account_gate import SyncAccountWriteGate
from app.modules.account.service.avatar import AVATAR_POLICY, AvatarReference
from app.modules.account.service.avatar_orphan_sweep import (
    AvatarOrphanSweepOutcome,
    AvatarOrphanSweepPolicy,
    AvatarOrphanSweepService,
)
from app.modules.account.service.avatar_reclaim import AvatarReclaimOutcome
from app.modules.account.tasks import reclaim_avatar_objects
from tests.support.avatars import png

NAMESPACE = "profile-avatar"
BUDGET = 240.0
"""The shared deadline a sweep gets when its timer starts at zero: the daily budget."""


def _frozen() -> float:
    return 0.0


@dataclass(frozen=True)
class ScanState:
    """The persisted scan position, read back for an assertion.

    ``updated_at`` is left out of equality so the position comparisons stay as they are;
    a test that cares about when the cursor was last committed asserts it directly.
    """

    position: UploadListCursor | None
    cycle_started_at: datetime
    last_completed_at: datetime | None
    updated_at: datetime | None = field(default=None, compare=False)


SweepRepositoryFactory = Callable[[Session], AvatarOrphanSweepRepository]
LockFactory = Callable[[Session], SyncAccountRowLock]


class SweepHarness:
    """Drive the sweep against one worker database and one private storage root."""

    def __init__(self, worker: LabelSuiteCelery, root: Path) -> None:
        self.worker = worker
        self.root = root
        self.storage = UploadStorage(root)

    def save(self, owner: uuid.UUID | str, content: bytes | None = None) -> str:
        """Publish one avatar image under ``owner`` and return its object key."""
        owner_key = owner.hex if isinstance(owner, uuid.UUID) else owner
        batch = self.storage.begin(UploadScope(NAMESPACE, owner_key))
        saved = batch.stage(BytesIO(content or png()), "avatar.png", AVATAR_POLICY)
        batch.publish()
        batch.retain()
        return saved.object_key

    def save_many(self, owner: uuid.UUID | str, count: int) -> list[str]:
        """Publish ``count`` objects under one owner and return their keys in scan order."""
        return sorted(self.save(owner, png(index + 1)) for index in range(count))

    def reference(self, object_key: str) -> str:
        """Return the stored ``avatar_url`` value that points at ``object_key``."""
        return AvatarReference("png", object_key).encode()

    def exists(self, owner: uuid.UUID | str, object_key: str) -> bool:
        """Return whether the published file of ``object_key`` is still on disk."""
        owner_key = owner.hex if isinstance(owner, uuid.UUID) else owner
        batch, file = object_key.split("-")
        return (self.root / NAMESPACE / owner_key / batch / "objects" / file).is_file()

    def sweep(
        self,
        deadline: float = BUDGET,
        *,
        clock: Clock,
        timer: MonotonicClock = _frozen,
        policy: AvatarOrphanSweepPolicy | None = None,
        scan_directory: ScanDirectory = os.scandir,
        repository: SweepRepositoryFactory | None = None,
        lock: LockFactory | None = None,
    ) -> AvatarOrphanSweepOutcome:
        """Run one sweep on a fresh worker session; ``deadline`` is a ``timer`` reading."""
        with worker_session(self.worker) as db:
            return AvatarOrphanSweepService(
                db,
                listing=UploadListing(self.root, scan_directory=scan_directory),
                policy=policy,
                clock=clock,
                timer=timer,
                repository=None if repository is None else repository(db),
                gate=None if lock is None else SyncAccountWriteGate(db, lock=lock(db)),
            ).sweep(deadline)

    def daily(
        self,
        now: datetime,
        *,
        clock: Clock | None = None,
        timer: MonotonicClock = _frozen,
        policy: AvatarOrphanSweepPolicy | None = None,
    ) -> tuple[AvatarReclaimOutcome, AvatarOrphanSweepOutcome]:
        """Run the daily avatar job body: reclaim due candidates, then sweep."""
        with worker_session(self.worker) as db:
            return reclaim_avatar_objects(
                db, self.root, clock=clock or (lambda: now), timer=timer, sweep_policy=policy
            )

    def candidates(self) -> dict[tuple[uuid.UUID, str], tuple[datetime, datetime]]:
        """Return every candidate's detachment and eligibility times."""
        with worker_session(self.worker) as db:
            rows = db.execute(
                select(
                    AccountAvatarReclaimCandidate.user_id,
                    AccountAvatarReclaimCandidate.object_key,
                    AccountAvatarReclaimCandidate.detached_at,
                    AccountAvatarReclaimCandidate.eligible_at,
                )
            )
            return {(user, key): (detached, eligible) for user, key, detached, eligible in rows}

    def state(self) -> ScanState | None:
        """Return the persisted scan position, or ``None`` before the first sweep."""
        with worker_session(self.worker) as db:
            row = db.scalars(select(AccountAvatarOrphanScanCursor)).one_or_none()
            if row is None:
                return None
            position = (
                None
                if row.owner_key is None or row.object_key is None
                else UploadListCursor(row.owner_key, row.object_key)
            )
            return ScanState(position, row.cycle_started_at, row.last_completed_at, row.updated_at)
