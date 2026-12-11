"""The orphan sweep's control flow at its listing and repository seams, on a real session.

The listing and the scan repository are stand-ins, but the account write gate and its
row lock are real (issue #1017): each owner is a row in the test database or missing,
the lock is noted by a pause hook at ``before_target``, and the worker session is a real
one whose ``commit`` and ``rollback`` are counted (and can be made to fail).
"""

import sqlite3
import uuid
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import cast

import pytest
from sqlalchemy import Engine, insert
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.db import create_sync_engine
from app.core.upload_listing import (
    StoredUploadObject,
    UploadListCursor,
    UploadListing,
    UploadListPage,
    UploadNamespace,
)
from app.core.upload_storage import UploadStorageError
from app.modules.account.models import User
from app.modules.account.models.avatar_reclaims import AccountAvatarOrphanScanCursor
from app.modules.account.repository import (
    AvatarOrphanSweepRepository,
    LockedAccount,
)
from app.modules.account.repository.account_lock import LockPoint
from app.modules.account.service.avatar import AvatarReference
from app.modules.account.service.avatar_orphan_sweep import (
    AvatarOrphanSweepOutcome,
    AvatarOrphanSweepPolicy,
    AvatarOrphanSweepService,
)
from tests.conftest import make_test_database_settings

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)
DEADLINE = 240.0
OWNER = uuid.UUID(int=7)
_Step = UploadListPage | Exception


def _object(index: int, owner: str = OWNER.hex) -> StoredUploadObject:
    return StoredUploadObject(owner, f"{index:032x}-{index:032x}")


def _at(item: StoredUploadObject) -> UploadListCursor:
    return UploadListCursor(item.owner_key, item.object_key)


def _full(*items: StoredUploadObject) -> UploadListPage:
    return UploadListPage(items, _at(items[-1]), False, False)


def _done(*items: StoredUploadObject) -> UploadListPage:
    return UploadListPage(items, None, True, False)


class _Listing:
    def __init__(self, *steps: _Step) -> None:
        self.steps = list(steps)
        self.calls: list[tuple[UploadListCursor | None, int, int]] = []

    def list_page(
        self, namespace: UploadNamespace, after: UploadListCursor | None, limit: int, budget: int
    ) -> UploadListPage:
        assert namespace == UploadNamespace("profile-avatar")
        self.calls.append((after, limit, budget))
        step = self.steps.pop(0) if self.steps else _done()
        if isinstance(step, Exception):
            raise step
        return step


class _Repository:
    def __init__(self, *, completed: bool = False, advance: bool = True) -> None:
        self.row: AccountAvatarOrphanScanCursor | None = None
        if completed:
            self.row = AccountAvatarOrphanScanCursor(
                scope="profile-avatar", cycle_started_at=NOW, last_completed_at=NOW
            )
        self.advance = advance
        self.calls: list[tuple[object, ...]] = []

    def load_cursor(self) -> AccountAvatarOrphanScanCursor | None:
        return self.row

    def start_cycle(self, completed: datetime | None, now: datetime) -> bool:
        self.calls.append(("start", completed, now))
        return True

    def advance_cursor(
        self, previous: UploadListCursor | None, current: UploadListCursor, now: datetime
    ) -> bool:
        self.calls.append(("advance", previous, current))
        return self.advance

    def complete_cycle(self, previous: UploadListCursor | None, now: datetime) -> bool:
        self.calls.append(("complete", previous, now))
        return True

    def insert_candidate_if_absent(
        self, account: LockedAccount, key: str, confirmed: datetime, eligible: datetime
    ) -> None:
        self.calls.append(("insert", account.id, key, confirmed, eligible))


class _Accounts:
    def __init__(self, avatars: dict[uuid.UUID, str | None] | None = None) -> None:
        self.avatars = {OWNER: None} if avatars is None else avatars
        self.locked: list[uuid.UUID] = []

    def store(self, engine: Engine) -> None:
        """Insert each owner not stored yet, with its avatar reference."""
        with Session(engine) as db:
            rows = [
                {
                    "id": owner,
                    "email": f"{owner.hex}@example.com",
                    "name": "n",
                    "role": "user",
                    "is_active": True,
                    "avatar_url": avatar,
                }
                for owner, avatar in self.avatars.items()
                if db.get(User, owner) is None
            ]
            if rows:
                db.execute(insert(User), rows)
            db.commit()

    def pause(self, point: LockPoint, user_id: uuid.UUID) -> None:
        if point == "before_target":
            self.locked.append(user_id)


class _Db:
    """Fails the second commit, the first object's, after the cycle start commits."""

    def __init__(self, commit_error: Exception | None = None) -> None:
        self.commits = 0
        self.rollbacks = 0
        self.commit_error = commit_error

    def wire(self, session: Session) -> None:
        """Count the real session's commits and rollbacks, failing the chosen commit."""
        commit, rollback = session.commit, session.rollback

        def counted_commit() -> None:
            if self.commit_error is not None and self.commits == 1:
                raise self.commit_error
            self.commits += 1
            commit()

        def counted_rollback() -> None:
            self.rollbacks += 1
            rollback()

        vars(session).update(commit=counted_commit, rollback=counted_rollback)


@pytest.fixture
def engine(account_db: AsyncSession, tmp_path: Path) -> Iterator[Engine]:
    """A worker-side engine on the migrated test database, with no account rows."""
    sync = create_sync_engine(make_test_database_settings(tmp_path))
    try:
        yield sync
    finally:
        sync.dispose()


def _sweep(
    engine: Engine,
    listing: _Listing,
    repository: _Repository | None = None,
    accounts: _Accounts | None = None,
    *,
    db: _Db | None = None,
    policy: AvatarOrphanSweepPolicy | None = None,
    clock: Callable[[], datetime] = lambda: NOW,
    timer: Callable[[], float] = lambda: 0.0,
) -> AvatarOrphanSweepOutcome:
    counted = db or _Db()
    lock = accounts or _Accounts()
    lock.store(engine)
    with Session(engine) as session:
        counted.wire(session)
        return AvatarOrphanSweepService(
            session,
            listing=cast(UploadListing, listing),
            policy=policy,
            clock=clock,
            timer=timer,
            repository=cast(AvatarOrphanSweepRepository, repository or _Repository()),
            pause=lock.pause,
        ).sweep(DEADLINE)


def _busy() -> OperationalError:
    error = sqlite3.OperationalError("busy")
    error.sqlite_errorcode = sqlite3.SQLITE_BUSY
    return OperationalError(None, None, error)


def test_an_expired_deadline_stops_before_any_listing_or_cursor_write(engine: Engine) -> None:
    listing, repository = _Listing(), _Repository()

    outcome = _sweep(engine, listing, repository, timer=lambda: DEADLINE)

    assert outcome == AvatarOrphanSweepOutcome(0, 0, 0, 0, 0, 0, False)
    assert listing.calls == [] and repository.calls == []


def test_the_deadline_is_checked_before_each_page_and_each_object(engine: Engine) -> None:
    def inserted(repository: _Repository) -> int:
        return sum(call[0] == "insert" for call in repository.calls)

    listing, repository = _Listing(_full(_object(1), _object(2)), _full(_object(3))), _Repository()
    outcome = _sweep(
        engine, listing, repository, timer=lambda: 0.0 if inserted(repository) < 2 else DEADLINE
    )
    assert outcome == AvatarOrphanSweepOutcome(2, 0, 2, 0, 1, 0, False)
    assert len(listing.calls) == 1

    listing, repository = _Listing(_done(_object(1), _object(2), _object(3))), _Repository()
    outcome = _sweep(
        engine, listing, repository, timer=lambda: 0.0 if inserted(repository) < 1 else DEADLINE
    )
    assert outcome == AvatarOrphanSweepOutcome(1, 0, 1, 0, 1, 0, False)
    assert "complete" not in [call[0] for call in repository.calls]


def test_object_and_entry_totals_shrink_each_request_and_stop_the_run(engine: Engine) -> None:
    objects = AvatarOrphanSweepPolicy(page_size=2, max_objects=3)
    listing = _Listing(_full(_object(1), _object(2)), _full(_object(3)))
    assert _sweep(engine, listing, policy=objects).processed == 3
    assert [(limit, budget) for _, limit, budget in listing.calls] == [(2, 200000), (1, 200000)]

    entries = AvatarOrphanSweepPolicy(page_entry_budget=10, max_entries=25)
    empty = UploadListPage((), UploadListCursor.owner_end("legacy"), False, True)
    listing = _Listing(empty, empty, empty, empty)
    assert _sweep(engine, listing, policy=entries).complete is False
    assert [budget for _, _, budget in listing.calls] == [10, 10, 5]


def test_an_exhausted_page_commits_its_boundary_and_continues_after_it(engine: Engine) -> None:
    boundary = UploadListCursor.batch_end(OWNER.hex, "f" * 31 + "0")
    listing = _Listing(UploadListPage((_object(1),), boundary, False, True), _done())
    repository = _Repository()

    outcome = _sweep(engine, listing, repository)

    assert outcome == AvatarOrphanSweepOutcome(1, 0, 1, 0, 1, 0, True)
    advances = [call[1:] for call in repository.calls if call[0] == "advance"]
    assert advances == [(None, _at(_object(1))), (_at(_object(1)), boundary)]
    assert [after for after, _, _ in listing.calls] == [None, boundary]
    assert repository.calls[-1] == ("complete", boundary, NOW)


@pytest.mark.parametrize(("max_entries", "failed"), [(2000000, 1), (200001, 0)])
def test_no_progress_fails_only_with_the_full_page_budget(
    engine: Engine, max_entries: int, failed: int
) -> None:
    stuck = UploadListPage((), None, False, True)
    policy = AvatarOrphanSweepPolicy(max_entries=max_entries)
    first = UploadListPage((), UploadListCursor.owner_end("legacy"), False, True)
    listing = _Listing(stuck) if failed else _Listing(first, stuck)
    repository = _Repository()

    outcome = _sweep(engine, listing, repository, policy=policy)

    assert (outcome.failed, outcome.complete) == (failed, False)
    assert [call[0] for call in repository.calls] == ["start"] + ([] if failed else ["advance"])


def test_a_moved_cursor_rolls_back_the_object_and_stops(engine: Engine) -> None:
    listing, repository, db = (
        _Listing(_full(_object(1), _object(2))),
        _Repository(advance=False),
        _Db(),
    )

    outcome = _sweep(engine, listing, repository, db=db)

    assert outcome == AvatarOrphanSweepOutcome(0, 0, 0, 0, 1, 1, False)
    assert len(listing.calls) == 1 and db.rollbacks >= 1
    assert [call[0] for call in repository.calls] == ["start", "insert", "advance"]


def test_a_write_conflict_on_commit_rolls_back_the_object_and_stops(engine: Engine) -> None:
    listing, db = _Listing(_full(_object(1), _object(2))), _Db(commit_error=_busy())
    accounts = _Accounts()

    outcome = _sweep(engine, listing, accounts=accounts, db=db)

    assert outcome == AvatarOrphanSweepOutcome(0, 0, 0, 0, 1, 1, False)
    assert len(listing.calls) == 1 and db.rollbacks >= 1


def test_another_failure_rolls_back_and_propagates(engine: Engine) -> None:
    db = _Db(commit_error=RuntimeError("unexpected"))

    with pytest.raises(RuntimeError, match="unexpected"):
        _sweep(engine, _Listing(_full(_object(1))), db=db)
    assert db.rollbacks >= 1


def test_a_listing_failure_counts_once_and_keeps_the_position(engine: Engine) -> None:
    repository = _Repository()

    outcome = _sweep(engine, _Listing(UploadStorageError("list_failed")), repository)

    assert outcome == AvatarOrphanSweepOutcome(0, 0, 0, 0, 0, 1, False)
    assert [call[0] for call in repository.calls] == ["start"]


def test_an_empty_complete_page_completes_the_cycle_without_starting_another(
    engine: Engine,
) -> None:
    repository = _Repository(completed=True)

    outcome = _sweep(engine, _Listing(_done()), repository)

    assert outcome == AvatarOrphanSweepOutcome(0, 0, 0, 0, 0, 0, True)
    assert [call[0] for call in repository.calls] == ["start", "complete"]
    assert repository.calls[0] == ("start", NOW, NOW)


# The listing only yields canonical lower-case owner segments, so an upper-case hex
# owner never reaches the sweep: the listing fails on it (tests/integration/test_upload_listing.py).
@pytest.mark.parametrize(
    "owner", ["legacy-owner", "0123456789abcdef0123456789abcdeg", OWNER.hex[:-1], OWNER.hex + "0"]
)
def test_owners_that_are_not_account_ids_are_never_locked(engine: Engine, owner: str) -> None:
    accounts, repository = _Accounts(), _Repository()

    outcome = _sweep(engine, _Listing(_done(_object(1, owner))), repository, accounts)

    assert outcome == AvatarOrphanSweepOutcome(1, 0, 0, 1, 1, 0, True)
    assert accounts.locked == []
    assert [call[0] for call in repository.calls] == ["start", "advance", "complete"]


def test_each_classification_counts_once_and_times_come_from_the_clock(engine: Engine) -> None:
    current, missing = _object(1), _object(2, uuid.UUID(int=8).hex)
    orphan, legacy = _object(3), _object(4)
    accounts = _Accounts({OWNER: AvatarReference("png", current.object_key).encode()})
    repository = _Repository()

    outcome = _sweep(
        engine, _Listing(_done(current, missing, orphan, legacy)), repository, accounts
    )

    assert outcome == AvatarOrphanSweepOutcome(4, 1, 2, 1, 1, 0, True)
    inserts = [call[1:] for call in repository.calls if call[0] == "insert"]
    eligible = NOW + timedelta(hours=24)
    assert inserts == [
        (OWNER, orphan.object_key, NOW, eligible),
        (OWNER, legacy.object_key, NOW, eligible),
    ]
