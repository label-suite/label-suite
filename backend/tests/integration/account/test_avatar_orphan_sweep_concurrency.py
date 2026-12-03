"""Concurrent profile writes, reclamation and the orphan sweep follow the latest reference.

Spec ``account-retention`` "並行儲存、回收與掃描以最新參照為準". On PostgreSQL the sweep runs
in a worker thread on its own connection and the order of the two transactions is set by
the account row lock; on SQLite, a single writer, the same two orders run one after the
other, as ``test_profile_avatar_transactions.py`` does.
"""

import asyncio
import shutil
import threading
import uuid
from datetime import UTC, datetime, timedelta
from io import BytesIO

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.upload_storage import UploadStorage
from app.modules.account.repository import AvatarReclaimRepository, LockedAvatar
from app.modules.account.schemas import ProfileUpdateRequest
from app.modules.account.service.avatar import AvatarReference, avatar_scope
from app.modules.account.service.email_change import EmailChangePolicy
from app.modules.account.service.profile import ProfileService
from tests.factories.accounts import add_user, reload_user
from tests.support.avatar_sweeps import NAMESPACE, ReclaimRepositoryFactory, SweepHarness
from tests.support.avatars import png

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 18, 0, tzinfo=UTC)
DAY = timedelta(hours=24)
ALMOST = timedelta(hours=23, minutes=59)
SWEPT = NOW + timedelta(minutes=1)


async def _write(
    db: AsyncSession, sweeps: SweepHarness, owner: uuid.UUID, image: bytes | None
) -> None:
    profile = ProfileService(
        db,
        policy=EmailChangePolicy(),
        email_change_available=False,
        storage=UploadStorage(sweeps.root),
    )
    fields = ProfileUpdateRequest.model_validate({"name": "n", "contactInfo": "c"})
    upload = None if image is None else (BytesIO(image), "photo.png")
    await profile.update_avatar(owner, fields, upload, NOW)


async def _current(db: AsyncSession, owner: uuid.UUID) -> str | None:
    reference = AvatarReference.parse((await reload_user(db, owner)).avatar_url)
    return None if reference is None else reference.object_key


def _sweep_in(sweeps: SweepHarness, repository: ReclaimRepositoryFactory | None = None) -> None:
    sweeps.sweep(SWEPT + timedelta(seconds=240), clock=lambda: SWEPT, reclaim_repository=repository)


class _Holding(AvatarReclaimRepository):
    """Signal once the account row is locked and keep it until released."""

    locked = threading.Event()
    release = threading.Event()

    def lock_user_and_get_avatar(self, user_id: uuid.UUID) -> LockedAvatar | None:
        result = super().lock_user_and_get_avatar(user_id)
        _Holding.locked.set()
        assert _Holding.release.wait(10)
        return result


class _Reaching(AvatarReclaimRepository):
    """Signal just before the sweep asks for the account row lock."""

    reaching = threading.Event()

    def lock_user_and_get_avatar(self, user_id: uuid.UUID) -> LockedAvatar | None:
        _Reaching.reaching.set()
        return super().lock_user_and_get_avatar(user_id)


async def _sweep_holds_then_write(
    sweeps: SweepHarness, db: AsyncSession, owner: uuid.UUID, image: bytes | None
) -> None:
    _Holding.locked.clear()
    _Holding.release.clear()
    sweeping = asyncio.create_task(asyncio.to_thread(_sweep_in, sweeps, _Holding))
    assert await asyncio.to_thread(_Holding.locked.wait, 10)
    writing = asyncio.create_task(_write(db, sweeps, owner, image))
    await asyncio.sleep(0.2)
    assert not writing.done()
    _Holding.release.set()
    await asyncio.gather(sweeping, writing)


async def _write_holds_then_sweep(
    sweeps: SweepHarness,
    db: AsyncSession,
    owner: uuid.UUID,
    image: bytes | None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    committing, allow = asyncio.Event(), asyncio.Event()
    commit = db.commit

    async def paused_commit() -> None:
        committing.set()
        await allow.wait()
        await commit()

    monkeypatch.setattr(db, "commit", paused_commit)
    writing = asyncio.create_task(_write(db, sweeps, owner, image))
    await asyncio.wait_for(committing.wait(), 5)
    _Reaching.reaching.clear()
    sweeping = asyncio.create_task(asyncio.to_thread(_sweep_in, sweeps, _Reaching))
    assert await asyncio.to_thread(_Reaching.reaching.wait, 10)
    await asyncio.sleep(0.2)
    assert not sweeping.done()
    allow.set()
    await asyncio.gather(writing, sweeping)
    monkeypatch.setattr(db, "commit", commit)


@pytest.mark.parametrize("action", ["replace", "remove"])
@pytest.mark.parametrize("first", ["sweep", "write"])
async def test_concurrent_write_and_sweep_keep_the_last_committed_avatar(
    sweeps: SweepHarness,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    monkeypatch: pytest.MonkeyPatch,
    action: str,
    first: str,
) -> None:
    owner = (await add_user(account_db)).id
    await _write(account_db, sweeps, owner, png(1))
    old = await _current(account_db, owner)
    assert old is not None
    image = png(4) if action == "replace" else None
    if migrated_engine.dialect.name != "postgresql":
        if first == "sweep":
            _sweep_in(sweeps)
        await _write(account_db, sweeps, owner, image)
        if first == "write":
            _sweep_in(sweeps)
    elif first == "sweep":
        await _sweep_holds_then_write(sweeps, account_db, owner, image)
    else:
        await _write_holds_then_sweep(sweeps, account_db, owner, image, monkeypatch)

    latest = await _current(account_db, owner)
    assert (latest is None) == (action == "remove")
    assert sweeps.candidates() == {(owner, old): (NOW, NOW + DAY)}

    reclaimed, _ = sweeps.daily(NOW + DAY + timedelta(hours=1))

    assert (reclaimed.deleted, sweeps.exists(owner, old)) == (1, False)
    if latest is not None:
        with sweeps.storage.open(avatar_scope(owner), latest) as stream:
            assert stream.read() == png(4)


async def test_a_new_object_that_becomes_current_after_confirmation_is_kept(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    pending = sweeps.save(user.id)
    sweeps.sweep(NOW + timedelta(seconds=240), clock=lambda: NOW)
    assert list(sweeps.candidates()) == [(user.id, pending)]
    user.avatar_url = sweeps.reference(pending)
    await account_db.commit()

    reclaimed, _ = sweeps.daily(NOW + DAY)

    assert (reclaimed.still_referenced, reclaimed.deleted) == (1, 0)
    assert sweeps.candidates() == {}
    with sweeps.storage.open(avatar_scope(user.id), pending) as stream:
        assert stream.read() == png()


async def test_an_uncommitted_new_object_is_reclaimed_after_confirmation(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    current = sweeps.save(user.id, png(1))
    user.avatar_url = sweeps.reference(current)
    await account_db.commit()
    unknown = sweeps.save(user.id, png(2))

    _, swept = sweeps.daily(NOW)
    early, _ = sweeps.daily(NOW + ALMOST)
    assert (swept.referenced, swept.confirmed, early.deleted) == (1, 1, 0)
    assert sweeps.exists(user.id, unknown)
    due, _ = sweeps.daily(NOW + DAY)

    assert (due.deleted, sweeps.exists(user.id, unknown)) == (1, False)
    with sweeps.storage.open(avatar_scope(user.id), current) as stream:
        assert stream.read() == png(1)


async def test_the_sweep_judges_each_account_only_by_its_own_reference(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    orphan_owner = await add_user(account_db, email="orphan-owner@example.test")
    other = await add_user(account_db, email="other-owner@example.test")
    shared = sweeps.save(orphan_owner.id)
    batch = shared.split("-")[0]
    (sweeps.root / NAMESPACE / other.id.hex).mkdir(mode=0o700)
    shutil.copytree(
        sweeps.root / NAMESPACE / orphan_owner.id.hex / batch,
        sweeps.root / NAMESPACE / other.id.hex / batch,
    )
    other.avatar_url = sweeps.reference(shared)
    await account_db.commit()

    _, swept = sweeps.daily(NOW)
    reclaimed, _ = sweeps.daily(NOW + DAY)

    assert (swept.confirmed, swept.referenced, reclaimed.deleted) == (1, 1, 1)
    assert not sweeps.exists(orphan_owner.id, shared)
    with sweeps.storage.open(avatar_scope(other.id), shared) as stream:
        assert stream.read() == png()


async def test_an_unknown_commit_alone_never_creates_a_candidate_or_deletes(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    current = sweeps.save(user.id, png(1))
    user.avatar_url = sweeps.reference(current)
    await account_db.commit()
    unknown = sweeps.save(user.id, png(2))
    ticks = iter([NOW])

    reclaimed, swept = sweeps.daily(NOW, clock=lambda: next(ticks, NOW + timedelta(seconds=240)))

    assert (reclaimed.processed, swept.processed) == (0, 0)
    assert sweeps.candidates() == {}
    assert sweeps.exists(user.id, current) and sweeps.exists(user.id, unknown)

    later = NOW + timedelta(hours=1)
    sweeps.sweep(later + timedelta(seconds=240), clock=lambda: later)
    assert sweeps.candidates() == {(user.id, unknown): (later, later + DAY)}
    early, _ = sweeps.daily(later + ALMOST)
    due, _ = sweeps.daily(later + DAY)

    assert (early.deleted, due.deleted) == (0, 1)
    assert not sweeps.exists(user.id, unknown)
    with sweeps.storage.open(avatar_scope(user.id), current) as stream:
        assert stream.read() == png(1)
