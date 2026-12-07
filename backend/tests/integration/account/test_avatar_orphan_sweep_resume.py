"""The orphan sweep resumes from its committed position and stops without skipping.

Spec ``account-retention``: "每日頭像工作以剩餘預算續跑本人頭像孤兒掃描" and "列舉或寫入
故障時掃描停止且不推進位置". Every test runs on SQLite and on PostgreSQL. Small bounds,
directory faults and interruptions reach the services through their constructors.
"""

import errno
import shutil
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from io import BytesIO

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import worker_session
from app.core.upload_listing import UploadListCursor
from app.core.upload_storage import UploadScope
from app.modules.account.models import AccountAvatarReclaimCandidate, User
from app.modules.account.repository import (
    AvatarOrphanSweepRepository,
    AvatarReclaimRepository,
    LockedAvatar,
)
from app.modules.account.service.avatar import AVATAR_POLICY
from app.modules.account.service.avatar_orphan_sweep import (
    AvatarOrphanSweepOutcome,
    AvatarOrphanSweepPolicy,
)
from tests.factories.accounts import add_user
from tests.support.avatar_sweeps import BUDGET, NAMESPACE, SweepHarness
from tests.support.avatars import png
from tests.support.scan_directory import Scanner

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 18, 0, tzinfo=UTC)


async def _users(db: AsyncSession, count: int) -> list[User]:
    users = [await add_user(db, email=f"sweep-{index}@example.test") for index in range(count)]
    return sorted(users, key=lambda user: user.id.hex)


def _at(owner: uuid.UUID, key: str) -> UploadListCursor:
    return UploadListCursor(owner.hex, key)


class _Recording(AvatarOrphanSweepRepository):
    """Record each committed-to-be position so a clock can react to progress."""

    def __init__(self, session: Session, advanced: list[UploadListCursor]) -> None:
        super().__init__(session)
        self.advanced = advanced

    def advance_cursor(
        self, previous: UploadListCursor | None, current: UploadListCursor, now: datetime
    ) -> bool:
        moved = super().advance_cursor(previous, current, now)
        if moved:
            self.advanced.append(current)
        return moved


class _InterruptThird(AvatarOrphanSweepRepository):
    """Stop the run inside the third object's transaction, before it commits."""

    def __init__(self, session: Session) -> None:
        super().__init__(session)
        self.calls = 0

    def advance_cursor(
        self, previous: UploadListCursor | None, current: UploadListCursor, now: datetime
    ) -> bool:
        self.calls += 1
        if self.calls == 3:
            raise RuntimeError("worker stopped")
        return super().advance_cursor(previous, current, now)


async def test_due_candidates_go_first_and_an_exhausted_budget_leaves_the_scan_untouched(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    (user,) = await _users(account_db, 1)
    due = sweeps.save(user.id, png(1))
    orphan = sweeps.save(user.id, png(2))
    account_db.add(
        AccountAvatarReclaimCandidate(
            user_id=user.id,
            object_key=due,
            detached_at=NOW - timedelta(days=2),
            eligible_at=NOW - timedelta(days=1),
        )
    )
    await account_db.commit()

    reclaimed, swept = sweeps.daily(
        NOW, timer=lambda: 0.0 if sweeps.exists(user.id, due) else BUDGET
    )

    assert (reclaimed.processed, reclaimed.deleted) == (1, 1)
    assert (swept.processed, swept.pages, swept.complete) == (0, 0, False)
    assert sweeps.candidates() == {}
    assert sweeps.state() is None
    assert sweeps.exists(user.id, orphan)


async def test_a_spent_time_budget_resumes_after_the_last_committed_object(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    (user,) = await _users(account_db, 1)
    keys = sweeps.save_many(user.id, 5)
    advanced: list[UploadListCursor] = []

    first = sweeps.sweep(
        clock=lambda: NOW,
        timer=lambda: 0.0 if len(advanced) < 2 else BUDGET,
        repository=lambda db: _Recording(db, advanced),
    )

    assert {key for _, key in sweeps.candidates()} == set(keys[:2])
    state = sweeps.state()
    assert state is not None and state.position == _at(user.id, keys[1])
    assert (first.processed, first.complete) == (2, False)

    later = NOW + timedelta(hours=1)
    second = sweeps.sweep(clock=lambda: later)

    assert (second.processed, second.confirmed, second.complete) == (3, 3, True)
    candidates = sweeps.candidates()
    assert sorted(key for _, key in candidates) == keys
    assert candidates[(user.id, keys[0])][0] == NOW


@pytest.mark.parametrize("jump", [timedelta(days=1), timedelta(days=-1)], ids=["ahead", "back"])
async def test_a_wall_clock_jump_does_not_change_the_sweep_budget(
    sweeps: SweepHarness, account_db: AsyncSession, jump: timedelta
) -> None:
    (user,) = await _users(account_db, 1)
    keys = sweeps.save_many(user.id, 5)
    advanced: list[UploadListCursor] = []

    outcome = sweeps.sweep(
        clock=lambda: NOW if not advanced else NOW + jump,
        timer=lambda: 120.0 * len(advanced),
        repository=lambda db: _Recording(db, advanced),
    )

    assert (outcome.processed, outcome.complete) == (2, False)
    state = sweeps.state()
    assert state is not None
    assert (state.position, state.cycle_started_at) == (_at(user.id, keys[1]), NOW)
    assert state.updated_at == NOW + jump
    assert sweeps.candidates() == {
        (user.id, keys[0]): (NOW, NOW + timedelta(hours=24)),
        (user.id, keys[1]): (NOW + jump, NOW + jump + timedelta(hours=24)),
    }


async def test_the_object_cap_keeps_the_position_for_the_next_run(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    (user,) = await _users(account_db, 1)
    keys = sweeps.save_many(user.id, 5)
    policy = AvatarOrphanSweepPolicy(max_objects=3)

    _, first = sweeps.daily(NOW, policy=policy)
    state = sweeps.state()
    _, second = sweeps.daily(NOW + timedelta(hours=1), policy=policy)

    assert (first.processed, first.complete) == (3, False)
    assert state is not None and state.position == _at(user.id, keys[2])
    assert (second.processed, second.complete) == (2, True)
    assert sorted(key for _, key in sweeps.candidates()) == keys


async def test_many_unpublished_entries_never_make_the_scan_reread_in_place(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    (user,) = await _users(account_db, 1)
    for owner in range(6):
        for _ in range(2):
            batch = sweeps.storage.begin(UploadScope(NAMESPACE, f"00-staged-{owner}"))
            batch.stage(BytesIO(png()), "avatar.png", AVATAR_POLICY)
    orphan = sweeps.save(user.id)
    policy = AvatarOrphanSweepPolicy(page_entry_budget=20, max_entries=40)
    positions: list[UploadListCursor] = []
    outcomes: list[AvatarOrphanSweepOutcome] = []
    for _ in range(10):
        scanner = Scanner()
        outcome = sweeps.sweep(
            clock=lambda: NOW,
            policy=policy,
            scan_directory=scanner,
            repository=lambda db: _Recording(db, positions),
        )
        assert scanner.reads <= 40
        outcomes.append(outcome)
        if outcome.complete:
            break

    assert len(outcomes) > 1
    assert all(o.failed == 0 and not o.complete for o in outcomes[:-1])
    assert outcomes[-1].complete
    assert positions == sorted(set(positions))
    assert list(sweeps.candidates()) == [(user.id, orphan)]


async def test_an_interrupted_object_leaves_no_half_result_and_is_redone_once(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    (user,) = await _users(account_db, 1)
    keys = sweeps.save_many(user.id, 5)

    with pytest.raises(RuntimeError, match="worker stopped"):
        sweeps.sweep(clock=lambda: NOW, repository=_InterruptThird)

    assert {key for _, key in sweeps.candidates()} == set(keys[:2])
    state = sweeps.state()
    assert state is not None and state.position == _at(user.id, keys[1])

    later = NOW + timedelta(hours=1)
    outcome = sweeps.sweep(clock=lambda: later)

    assert (outcome.processed, outcome.complete) == (3, True)
    candidates = sweeps.candidates()
    assert sorted(key for _, key in candidates) == keys
    assert [candidates[(user.id, key)][0] for key in keys] == [NOW, NOW, later, later, later]


async def test_a_finished_cycle_stops_and_earlier_new_objects_wait_for_the_next(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    early, late = await _users(account_db, 2)
    keys = sweeps.save_many(late.id, 3)
    sweeps.sweep(clock=lambda: NOW, policy=AvatarOrphanSweepPolicy(max_objects=2))
    added = sweeps.save(early.id)

    finishing = sweeps.sweep(clock=lambda: NOW)

    assert (finishing.processed, finishing.complete) == (1, True)
    assert sorted(key for _, key in sweeps.candidates()) == keys
    state = sweeps.state()
    assert state is not None and state.last_completed_at == NOW

    later = NOW + timedelta(days=1)
    restarted = sweeps.sweep(clock=lambda: later)

    assert (restarted.processed, restarted.confirmed, restarted.complete) == (4, 4, True)
    assert sweeps.candidates()[(early.id, added)] == (later, later + timedelta(hours=24))


async def _two_then_more(
    sweeps: SweepHarness, account_db: AsyncSession
) -> tuple[User, User, list[str]]:
    first, second = await _users(account_db, 2)
    return first, second, sweeps.save_many(first.id, 2)


def _assert_stopped_after_second(
    sweeps: SweepHarness, first: User, keys: list[str], position: UploadListCursor
) -> None:
    assert {key for _, key in sweeps.candidates()} == set(keys)
    state = sweeps.state()
    assert state is not None and state.position == position and state.last_completed_at is None


@pytest.mark.parametrize("fault", ["noncanonical", "permission", "io"])
async def test_a_listing_fault_stops_the_scan_without_moving_the_position(
    sweeps: SweepHarness, account_db: AsyncSession, fault: str
) -> None:
    first, second, keys = await _two_then_more(sweeps, account_db)
    later = sweeps.save_many(second.id, 2)
    scanner = Scanner()
    owner_directory = sweeps.root / NAMESPACE / second.id.hex
    stray = owner_directory / "not-a-batch"
    if fault == "noncanonical":
        stray.mkdir(mode=0o700)
    else:
        error = (
            PermissionError(errno.EACCES, "denied")
            if fault == "permission"
            else OSError(errno.EIO, "io")
        )
        scanner.failures[owner_directory] = error
    policy = AvatarOrphanSweepPolicy(page_size=2)

    failed = sweeps.sweep(clock=lambda: NOW, policy=policy, scan_directory=scanner)

    assert (failed.processed, failed.failed, failed.complete) == (2, 1, False)
    _assert_stopped_after_second(sweeps, first, keys, _at(first.id, keys[1]))

    if fault == "noncanonical":
        stray.rmdir()
    scanner.failures.clear()
    retried = sweeps.sweep(clock=lambda: NOW, policy=policy, scan_directory=scanner)

    assert (retried.processed, retried.failed, retried.complete) == (2, 0, True)
    assert {key for _, key in sweeps.candidates()} == {*keys, *later}


class _Interfering(AvatarReclaimRepository):
    """Let another connection act just before the sweep locks the second account."""

    def __init__(self, session: Session, owner: uuid.UUID, act: Callable[[Session], None]) -> None:
        super().__init__(session)
        self.session, self.owner, self.act = session, owner, act

    def lock_user_and_get_avatar(self, user_id: uuid.UUID) -> LockedAvatar | None:
        if user_id == self.owner:
            self.act(self.session)
        return super().lock_user_and_get_avatar(user_id)


@pytest.mark.parametrize("conflict", ["moved-cursor", "write-lock"])
async def test_an_uncommittable_object_is_not_passed(
    sweeps: SweepHarness, account_db: AsyncSession, conflict: str
) -> None:
    first, second, keys = await _two_then_more(sweeps, account_db)
    sweeps.save_many(second.id, 2)
    moved_to = UploadListCursor.owner_end(first.id.hex)
    with worker_session(sweeps.worker) as other:

        def act(session: Session) -> None:
            if conflict == "moved-cursor":
                assert AvatarOrphanSweepRepository(other).advance_cursor(
                    _at(first.id, keys[1]), moved_to, NOW
                )
                other.commit()
                return
            assert AvatarReclaimRepository(other).lock_user_and_get_avatar(second.id)
            if session.get_bind().dialect.name == "postgresql":
                session.execute(select(func.set_config("lock_timeout", "100ms", True)))

        outcome = sweeps.sweep(
            clock=lambda: NOW,
            reclaim_repository=lambda db: _Interfering(db, second.id, act),
        )
        other.rollback()

    assert (outcome.processed, outcome.failed, outcome.complete) == (2, 1, False)
    expected = moved_to if conflict == "moved-cursor" else _at(first.id, keys[1])
    _assert_stopped_after_second(sweeps, first, keys, expected)


async def test_a_directory_larger_than_the_page_budget_stops_without_moving_on(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    first, second, keys = await _two_then_more(sweeps, account_db)
    batch = sweeps.storage.begin(UploadScope(NAMESPACE, second.id.hex))
    for index in range(12):
        batch.stage(BytesIO(png(index + 1)), "avatar.png", AVATAR_POLICY)
    batch.publish()
    batch.retain()
    before = sorted(path.name for path in sweeps.root.rglob("*"))
    policy = AvatarOrphanSweepPolicy(page_entry_budget=10)

    outcome = sweeps.sweep(clock=lambda: NOW, policy=policy)

    assert (outcome.processed, outcome.failed, outcome.complete) == (2, 1, False)
    _assert_stopped_after_second(sweeps, first, keys, UploadListCursor.owner_end(first.id.hex))
    assert sorted(path.name for path in sweeps.root.rglob("*")) == before


async def test_a_missing_storage_root_is_an_empty_completed_cycle(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    await _users(account_db, 1)
    shutil.rmtree(sweeps.root, ignore_errors=True)

    _, outcome = sweeps.daily(NOW)

    assert (outcome.processed, outcome.failed, outcome.complete) == (0, 0, True)
    assert sweeps.candidates() == {}
    assert not sweeps.root.exists()
    state = sweeps.state()
    assert state is not None and state.last_completed_at == NOW
