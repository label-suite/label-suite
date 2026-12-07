"""Integration tests for committed avatar candidates and precise daily reclamation."""

import shutil
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of, worker_session
from app.core.clock import Clock, MonotonicClock
from app.core.config import WorkerSettings
from app.core.upload_storage import UploadNotFoundError, UploadStorage
from app.modules.account.models import AccountAvatarReclaimCandidate, User
from app.modules.account.service.avatar import AVATAR_POLICY, AvatarReference, avatar_scope
from app.modules.account.service.avatar_reclaim import (
    AvatarReclaimOutcome,
    AvatarReclaimPolicy,
    AvatarReclaimService,
)
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user
from tests.support.avatars import png
from tests.support.retention import SteppingClock, SteppingTimer

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 12, 0, tzinfo=UTC)


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """Yield a worker app that shares the selected migrated database."""
    database = make_test_database_settings(tmp_path)
    app = create_celery_app(
        WorkerSettings(
            database_url=database.database_url,
            sqlite_path=database.sqlite_path,
            upload_storage_root=tmp_path / "uploads",
            redis_url="redis://127.0.0.1:1",
        )
    )
    try:
        yield app
    finally:
        worker_database = database_of(app)
        assert worker_database is not None
        worker_database.dispose()


def _save(storage: UploadStorage, owner: uuid.UUID, content: bytes) -> AvatarReference:
    batch = storage.begin(avatar_scope(owner))
    saved = batch.stage(BytesIO(content), "avatar.png", AVATAR_POLICY)
    batch.publish()
    batch.retain()
    return AvatarReference.from_upload(saved)


async def _candidate(
    db: AsyncSession,
    user: User,
    reference: AvatarReference,
    *,
    detached_at: datetime,
) -> None:
    db.add(
        AccountAvatarReclaimCandidate(
            user_id=user.id,
            object_key=reference.object_key,
            detached_at=detached_at,
            eligible_at=detached_at + timedelta(hours=24),
        )
    )
    await db.commit()


async def _candidate_keys(db: AsyncSession) -> set[tuple[uuid.UUID, str]]:
    rows = await db.execute(
        select(
            AccountAvatarReclaimCandidate.user_id,
            AccountAvatarReclaimCandidate.object_key,
        )
    )
    return set(rows.tuples())


def _run(
    worker: LabelSuiteCelery,
    storage: UploadStorage,
    now: datetime = NOW,
    *,
    policy: AvatarReclaimPolicy | None = None,
    clock: Clock | None = None,
    timer: MonotonicClock = lambda: 0.0,
    deadline: float | None = None,
) -> AvatarReclaimOutcome:
    with worker_session(worker) as db:
        return AvatarReclaimService(
            db,
            storage=storage,
            policy=policy,
            clock=clock or (lambda: now),
            timer=timer,
        ).reclaim(deadline=deadline)


async def test_candidate_at_twenty_three_hours_fifty_nine_minutes_is_kept(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    user = await add_user(account_db)
    reference = _save(storage, user.id, png())
    await _candidate(account_db, user, reference, detached_at=NOW - timedelta(hours=23, minutes=59))

    outcome = _run(worker, storage)

    assert outcome == AvatarReclaimOutcome(0, 0, 0, 0, 0, 0, True)
    assert await _candidate_keys(account_db) == {(user.id, reference.object_key)}
    with storage.open(avatar_scope(user.id), reference.object_key) as stream:
        assert stream.read() == png()


async def test_candidate_at_twenty_four_hours_is_deleted_and_rerun_is_safe(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    user = await add_user(account_db)
    reference = _save(storage, user.id, png())
    await _candidate(account_db, user, reference, detached_at=NOW - timedelta(hours=24))

    first = _run(worker, storage)
    second = _run(worker, storage)

    assert first == AvatarReclaimOutcome(1, 1, 0, 0, 0, 1, True)
    assert second == AvatarReclaimOutcome(0, 0, 0, 0, 0, 0, True)
    assert await _candidate_keys(account_db) == set()


async def test_current_avatar_reference_removes_only_the_candidate(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    user = await add_user(account_db)
    reference = _save(storage, user.id, png())
    user.avatar_url = reference.encode()
    await _candidate(account_db, user, reference, detached_at=NOW - timedelta(days=2))

    outcome = _run(worker, storage)

    assert outcome == AvatarReclaimOutcome(1, 0, 0, 1, 0, 1, True)
    assert await _candidate_keys(account_db) == set()
    with storage.open(avatar_scope(user.id), reference.object_key) as stream:
        assert stream.read() == png()


async def test_missing_file_completes_the_candidate(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    user = await add_user(account_db)
    reference = _save(storage, user.id, png())
    await _candidate(account_db, user, reference, detached_at=NOW - timedelta(days=2))
    target = next(path for path in (tmp_path / "uploads").rglob("*") if path.is_file())
    target.unlink()

    outcome = _run(worker, storage)

    assert outcome == AvatarReclaimOutcome(1, 0, 1, 0, 0, 1, True)
    assert await _candidate_keys(account_db) == set()


async def test_one_storage_failure_keeps_its_candidate_and_continues_other_accounts(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    failed = await add_user(account_db, email="failed@example.test")
    completed = await add_user(account_db, email="completed@example.test")
    failed_ref = _save(storage, failed.id, png())
    completed_ref = _save(storage, completed.id, png(4))
    await _candidate(account_db, failed, failed_ref, detached_at=NOW - timedelta(days=3))
    await _candidate(account_db, completed, completed_ref, detached_at=NOW - timedelta(days=2))
    shutil.rmtree(tmp_path / "uploads" / "profile-avatar" / failed.id.hex)

    outcome = _run(worker, storage)

    assert outcome == AvatarReclaimOutcome(2, 1, 0, 0, 1, 1, False)
    assert await _candidate_keys(account_db) == {(failed.id, failed_ref.object_key)}
    assert not list((tmp_path / "uploads" / "profile-avatar" / completed.id.hex).rglob("*"))


async def test_missing_storage_root_keeps_the_candidate_for_a_later_run(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    user = await add_user(account_db)
    reference = _save(storage, user.id, png())
    await _candidate(account_db, user, reference, detached_at=NOW - timedelta(days=2))
    shutil.rmtree(tmp_path / "uploads")

    outcome = _run(worker, storage)

    assert outcome == AvatarReclaimOutcome(1, 0, 0, 0, 1, 1, False)
    assert await _candidate_keys(account_db) == {(user.id, reference.object_key)}


async def test_repaired_storage_fault_reclaims_the_same_candidate_on_the_next_run(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    user = await add_user(account_db)
    reference = _save(storage, user.id, png())
    await _candidate(account_db, user, reference, detached_at=NOW - timedelta(days=2))
    owner_directory = tmp_path / "uploads" / "profile-avatar" / user.id.hex
    unavailable_directory = owner_directory.with_name(f"{user.id.hex}.unavailable")
    owner_directory.rename(unavailable_directory)

    failed = _run(worker, storage)

    assert failed == AvatarReclaimOutcome(1, 0, 0, 0, 1, 1, False)
    assert await _candidate_keys(account_db) == {(user.id, reference.object_key)}

    unavailable_directory.rename(owner_directory)
    retried = _run(worker, storage)

    assert retried == AvatarReclaimOutcome(1, 1, 0, 0, 0, 1, True)
    assert await _candidate_keys(account_db) == set()


def _assert_readable(
    storage: UploadStorage, owner: uuid.UUID, reference: AvatarReference, content: bytes
) -> None:
    with storage.open(avatar_scope(owner), reference.object_key) as stream:
        assert stream.read() == content


async def test_fault_and_retry_keep_the_other_accounts_files(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    failed = await add_user(account_db, email="retry-failed@example.test")
    other = await add_user(account_db, email="retry-other@example.test")
    failed_ref = _save(storage, failed.id, png())
    historical_ref = _save(storage, other.id, png(4))
    current_ref = _save(storage, other.id, png(8))
    kept_ref = _save(storage, other.id, png(6))
    other.avatar_url = current_ref.encode()
    await _candidate(account_db, failed, failed_ref, detached_at=NOW - timedelta(days=3))
    await _candidate(account_db, other, historical_ref, detached_at=NOW - timedelta(days=2))
    failed_owner_directory = tmp_path / "uploads" / "profile-avatar" / failed.id.hex
    unavailable_directory = failed_owner_directory.with_name(f"{failed.id.hex}.unavailable")
    failed_owner_directory.rename(unavailable_directory)

    first = _run(worker, storage)

    assert first == AvatarReclaimOutcome(2, 1, 0, 0, 1, 1, False)
    assert await _candidate_keys(account_db) == {(failed.id, failed_ref.object_key)}
    _assert_readable(storage, other.id, current_ref, png(8))
    _assert_readable(storage, other.id, kept_ref, png(6))
    with pytest.raises(UploadNotFoundError):
        storage.open(avatar_scope(other.id), historical_ref.object_key)

    unavailable_directory.rename(failed_owner_directory)
    retried = _run(worker, storage)

    assert retried == AvatarReclaimOutcome(1, 1, 0, 0, 0, 1, True)
    assert await _candidate_keys(account_db) == set()
    _assert_readable(storage, other.id, current_ref, png(8))
    _assert_readable(storage, other.id, kept_ref, png(6))
    with pytest.raises(UploadNotFoundError):
        storage.open(avatar_scope(other.id), historical_ref.object_key)


async def test_time_budget_keeps_remaining_candidates_and_next_run_continues(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    first = await add_user(account_db, email="first-budget@example.test")
    second = await add_user(account_db, email="second-budget@example.test")
    first_ref = _save(storage, first.id, png())
    second_ref = _save(storage, second.id, png(8))
    detached_at = NOW - timedelta(days=2)
    await _candidate(account_db, first, first_ref, detached_at=detached_at)
    await _candidate(account_db, second, second_ref, detached_at=detached_at)
    policy = AvatarReclaimPolicy(batch_size=1, time_budget=timedelta(seconds=240))
    first_run = _run(worker, storage, policy=policy, timer=SteppingTimer(80.0))
    remaining = await _candidate_keys(account_db)
    second_run = _run(worker, storage, policy=policy)

    assert first_run == AvatarReclaimOutcome(1, 1, 0, 0, 0, 1, False)
    assert len(remaining) == 1
    assert second_run == AvatarReclaimOutcome(1, 1, 0, 0, 0, 1, True)
    assert await _candidate_keys(account_db) == set()


@pytest.mark.parametrize("jump", [timedelta(days=1), timedelta(days=-1)], ids=["ahead", "back"])
async def test_a_wall_clock_jump_does_not_change_the_reclaim_budget(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path, jump: timedelta
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    user = await add_user(account_db, email="jump-budget@example.test")
    due = [_save(storage, user.id, png(index + 1)) for index in range(6)]
    for reference in due:
        await _candidate(account_db, user, reference, detached_at=NOW - timedelta(days=2))
    young = _save(storage, user.id, png(9))
    await _candidate(account_db, user, young, detached_at=NOW - timedelta(hours=12))
    wall = SteppingClock(NOW, jump)

    outcome = _run(
        worker,
        storage,
        policy=AvatarReclaimPolicy(batch_size=2, time_budget=timedelta(minutes=4)),
        clock=wall,
        timer=SteppingTimer(40.0),
        deadline=240.0,
    )

    assert outcome == AvatarReclaimOutcome(4, 4, 0, 0, 0, 2, False)
    assert wall.calls == 1
    remaining = {key for _, key in await _candidate_keys(account_db)}
    assert len(remaining & {reference.object_key for reference in due}) == 2
    assert young.object_key in remaining and len(remaining) == 3
    with storage.open(avatar_scope(user.id), young.object_key) as stream:
        assert stream.read() == png(9)


async def test_the_reclaim_step_deletes_nothing_without_a_candidate(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    first = await add_user(account_db, email="first@example.test")
    other = await add_user(account_db, email="other@example.test")
    first_ref = _save(storage, first.id, png())
    other_ref = _save(storage, other.id, png(7))

    outcome = _run(worker, storage)

    assert outcome == AvatarReclaimOutcome(0, 0, 0, 0, 0, 0, True)
    for owner, reference, expected in (
        (first.id, first_ref, png()),
        (other.id, other_ref, png(7)),
    ):
        with storage.open(avatar_scope(owner), reference.object_key) as stream:
            assert stream.read() == expected


async def test_one_accounts_candidate_never_deletes_another_accounts_objects(
    worker: LabelSuiteCelery, account_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    candidate_owner = await add_user(account_db, email="candidate-owner@example.test")
    other = await add_user(account_db, email="unrelated-owner@example.test")
    candidate_ref = _save(storage, candidate_owner.id, png())
    other_ref = _save(storage, other.id, png(9))
    await _candidate(
        account_db,
        candidate_owner,
        candidate_ref,
        detached_at=NOW - timedelta(days=2),
    )

    outcome = _run(worker, storage)

    assert outcome == AvatarReclaimOutcome(1, 1, 0, 0, 0, 1, True)
    with storage.open(avatar_scope(other.id), other_ref.object_key) as stream:
        assert stream.read() == png(9)
