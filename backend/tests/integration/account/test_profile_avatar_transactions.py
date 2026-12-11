"""Profile writes serialize on the account and keep committed file references readable."""

import asyncio
import sqlite3
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of, worker_session
from app.core.clock import utc_now
from app.core.config import WorkerSettings
from app.core.upload_storage import UploadStorage, UploadStorageError
from app.modules.account.models import AccountAvatarReclaimCandidate, User
from app.modules.account.repository import (
    AsyncAvatarReclaimRepository,
)
from app.modules.account.repository.account_lock import AccountRowLock, SyncAccountRowLock
from app.modules.account.schemas import ProfileUpdateRequest
from app.modules.account.service.avatar import AvatarReference, avatar_scope
from app.modules.account.service.avatar_reclaim import AvatarReclaimOutcome, AvatarReclaimService
from app.modules.account.service.email_change import EmailChangePolicy
from app.modules.account.service.errors import AccountUpdateConflictError
from app.modules.account.service.profile import ProfileService
from tests.conftest import make_test_database_settings
from tests.factories.accounts import add_user, reload_user
from tests.support.avatars import png
from tests.support.locked import locked

pytestmark = pytest.mark.integration


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    """Yield a worker app that opens sync sessions on the selected migrated database."""
    database = make_test_database_settings(tmp_path)
    app = create_celery_app(
        WorkerSettings(
            database_url=database.database_url,
            sqlite_path=database.sqlite_path,
            upload_storage_root=tmp_path,
            redis_url="redis://127.0.0.1:1",
        )
    )
    try:
        yield app
    finally:
        worker_database = database_of(app)
        assert worker_database is not None
        worker_database.dispose()


def service(db: AsyncSession, root: Path) -> ProfileService:
    return ProfileService(
        db, policy=EmailChangePolicy(), email_change_available=False, storage=UploadStorage(root)
    )


async def write(
    profile: ProfileService,
    owner: UUID,
    name: str,
    image: bytes | None,
    at: datetime | None = None,
) -> None:
    fields = ProfileUpdateRequest.model_validate({"name": name, "contactInfo": name})
    upload = (BytesIO(image), "photo.png") if image is not None else None
    await profile.update_avatar(owner, fields, upload, at or utc_now())


async def candidates(db: AsyncSession, owner: UUID) -> list[AccountAvatarReclaimCandidate]:
    result = await db.execute(
        select(AccountAvatarReclaimCandidate)
        .where(AccountAvatarReclaimCandidate.user_id == owner)
        .order_by(AccountAvatarReclaimCandidate.object_key)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def stored(db: AsyncSession, owner: UUID, root: Path) -> tuple[str, str, bytes | None]:
    user = await reload_user(db, owner)
    ref = AvatarReference.parse(user.avatar_url)
    if ref is None:
        assert user.avatar_url is None
        return user.name, user.contact_info, None
    with UploadStorage(root).open(avatar_scope(owner), ref.object_key) as stream:
        return user.name, user.contact_info, stream.read()


def observe_lock_attempt(db: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> asyncio.Event:
    reached_lock = asyncio.Event()
    execute = db.execute

    async def at_lock(*args, **kwargs):
        reached_lock.set()
        return await execute(*args, **kwargs)

    monkeypatch.setattr(db, "execute", at_lock)
    return reached_lock


@pytest.mark.parametrize(
    ("first", "second"),
    [("replace", "patch"), ("replace", "remove"), ("remove", "patch"), ("remove", "remove")],
)
async def test_competing_writes_apply_in_lock_order(
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    first: str,
    second: str,
) -> None:
    owner = (await add_user(account_db)).id
    profile = service(account_db, tmp_path)
    # Removing after a concurrent replacement must work even if auth had cached NULL.
    initial = None if (first, second) == ("replace", "remove") else png()
    await write(profile, owner, "original", initial)
    committing = asyncio.Event()
    release = asyncio.Event()
    commit = account_db.commit

    async def pause_commit() -> None:
        committing.set()
        await release.wait()
        await commit()

    monkeypatch.setattr(account_db, "commit", pause_commit)
    async with AsyncSession(migrated_engine, expire_on_commit=False) as concurrent:
        other = service(concurrent, tmp_path)
        # Authentication already loaded this account in the second request.
        snapshot = await concurrent.get(User, owner)
        assert snapshot is not None and (snapshot.avatar_url is None) == (initial is None)
        changing = asyncio.create_task(
            write(profile, owner, "first", png(4) if first == "replace" else None)
        )
        await asyncio.wait_for(committing.wait(), 5)
        reached_lock = observe_lock_attempt(concurrent, monkeypatch)
        later = asyncio.create_task(
            other.update(owner, "last", "last", utc_now())
            if second == "patch"
            else write(other, owner, "last", None)
        )
        await asyncio.wait_for(reached_lock.wait(), 5)
        release.set()
        _, projected = await asyncio.gather(changing, later)
        if second == "patch":
            assert (projected.avatar_url is not None) == (first == "replace")
    expected_image = png(4) if first == "replace" and second == "patch" else None
    assert await stored(account_db, owner, tmp_path) == ("last", "last", expected_image)


def deny_publish_rename(monkeypatch: pytest.MonkeyPatch) -> None:
    rename = Path.rename

    def deny_publish(source: Path, target: Path) -> Path:
        if source.name == ".staged" and target.name == "objects":
            raise PermissionError("rename denied")
        return rename(source, target)

    monkeypatch.setattr(Path, "rename", deny_publish)


@pytest.mark.parametrize("phase", ["publish", "flush", "rejected", "unknown", "committed"])
async def test_failed_attempt_preserves_files_according_to_commit_evidence(
    account_db: AsyncSession, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, phase: str
) -> None:
    owner = (await add_user(account_db)).id
    profile = service(account_db, tmp_path)
    await write(profile, owner, "original", png())
    commit = account_db.commit

    async def fail_commit() -> None:
        if phase == "rejected":
            error = sqlite3.OperationalError("busy")
            error.sqlite_errorcode = sqlite3.SQLITE_BUSY
            raise OperationalError(None, None, error)
        if phase == "committed":
            await commit()
        raise OSError("lost commit acknowledgement")

    async def fail_flush() -> None:
        raise RuntimeError("failed before commit")

    if phase == "publish":
        deny_publish_rename(monkeypatch)
    elif phase == "flush":
        monkeypatch.setattr(account_db, "flush", fail_flush)
    else:
        monkeypatch.setattr(account_db, "commit", fail_commit)
    error = (
        AccountUpdateConflictError
        if phase == "rejected"
        else (RuntimeError, OSError, UploadStorageError)
    )
    with pytest.raises(error):
        await write(profile, owner, "new", png(7))
    # A request's session dependency also rolls back after an exception.
    await account_db.rollback()
    committed = phase == "committed"
    assert await stored(account_db, owner, tmp_path) == (
        ("new", "new", png(7)) if committed else ("original", "original", png())
    )
    expected_files = [png(), png(7)] if committed or phase == "unknown" else [png()]
    assert published_bytes(tmp_path) == sorted(expected_files)
    rows = await candidates(account_db, owner)
    assert len(rows) == (1 if committed else 0)


async def test_database_lock_rejection_discards_only_the_losing_batch(
    account_db: AsyncSession, migrated_engine: AsyncEngine, tmp_path: Path
) -> None:
    owner = (await add_user(account_db)).id
    await write(service(account_db, tmp_path), owner, "original", png())
    async with AsyncSession(migrated_engine) as locker:
        assert await AccountRowLock(locker).acquire(owner)
        if migrated_engine.dialect.name == "postgresql":
            await account_db.execute(select(func.set_config("lock_timeout", "100ms", True)))
        with pytest.raises(AccountUpdateConflictError):
            await write(service(account_db, tmp_path), owner, "losing", png(7))
    assert await stored(account_db, owner, tmp_path) == ("original", "original", png())
    assert published_bytes(tmp_path) == [png()]


async def test_worker_lock_timeout_keeps_the_current_avatar_readable(
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    worker: LabelSuiteCelery,
    tmp_path: Path,
) -> None:
    owner = (await add_user(account_db)).id
    await write(service(account_db, tmp_path), owner, "current", png())

    with worker_session(worker) as db:
        locked = SyncAccountRowLock(db).acquire(owner)
        assert locked is not None
        if migrated_engine.dialect.name == "postgresql":
            await account_db.execute(select(func.set_config("lock_timeout", "100ms", True)))
        with pytest.raises(AccountUpdateConflictError):
            await write(service(account_db, tmp_path), owner, "losing", png(7))
        db.commit()

    assert await stored(account_db, owner, tmp_path) == ("current", "current", png())
    assert published_bytes(tmp_path) == [png()]


async def test_committed_profile_replace_is_reclaimed_without_deleting_the_new_avatar(
    account_db: AsyncSession,
    worker: LabelSuiteCelery,
    tmp_path: Path,
) -> None:
    owner = (await add_user(account_db)).id
    profile = service(account_db, tmp_path)
    replacement_at = datetime(2026, 12, 2, 8, 0, tzinfo=UTC)
    await write(profile, owner, "old", png(), replacement_at - timedelta(days=1))
    await write(profile, owner, "new", png(4), replacement_at)

    with worker_session(worker) as db:
        outcome = AvatarReclaimService(
            db,
            storage=UploadStorage(tmp_path),
            clock=lambda: replacement_at + timedelta(hours=24),
        ).reclaim()

    assert outcome == AvatarReclaimOutcome(1, 1, 0, 0, 0, 1, True)
    assert await candidates(account_db, owner) == []
    assert await stored(account_db, owner, tmp_path) == ("new", "new", png(4))
    assert published_bytes(tmp_path) == [png(4)]


def published_bytes(root: Path) -> list[bytes]:
    return sorted(path.read_bytes() for path in root.glob("profile-avatar/*/*/objects/*"))


async def test_replacing_and_removing_an_avatar_commit_the_old_object_candidate(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    owner = (await add_user(account_db)).id
    profile = service(account_db, tmp_path)
    initial_at = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
    replacement_at = datetime(2026, 12, 2, 9, 0, tzinfo=UTC)
    removal_at = datetime(2026, 12, 3, 10, 0, tzinfo=UTC)
    await write(profile, owner, "initial", png(), initial_at)
    initial_ref = AvatarReference.parse((await reload_user(account_db, owner)).avatar_url)
    assert initial_ref is not None
    assert await candidates(account_db, owner) == []

    await write(profile, owner, "replacement", png(4), replacement_at)
    replacement_ref = AvatarReference.parse((await reload_user(account_db, owner)).avatar_url)
    assert replacement_ref is not None
    after_replacement = await candidates(account_db, owner)

    await write(profile, owner, "removed", None, removal_at)
    after_removal = await candidates(account_db, owner)

    assert [row.object_key for row in after_replacement] == [initial_ref.object_key]
    assert after_replacement[0].detached_at == replacement_at
    assert after_replacement[0].eligible_at == replacement_at + timedelta(hours=24)
    assert {row.object_key for row in after_removal} == {
        initial_ref.object_key,
        replacement_ref.object_key,
    }
    removed = next(row for row in after_removal if row.object_key == replacement_ref.object_key)
    assert removed.detached_at == removal_at
    assert removed.eligible_at == removal_at + timedelta(hours=24)
    assert published_bytes(tmp_path) == sorted([png(), png(4)])


async def test_text_only_and_legacy_avatar_updates_do_not_create_candidates(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    owner = (await add_user(account_db)).id
    profile = service(account_db, tmp_path)

    await profile.update(owner, "text", "only", datetime(2026, 12, 2, tzinfo=UTC))
    user = await reload_user(account_db, owner)
    user.avatar_url = "https://legacy.example.test/avatar.png"
    await account_db.commit()
    await write(profile, owner, "removed", None, datetime(2026, 12, 3, tzinfo=UTC))

    assert await candidates(account_db, owner) == []


async def test_detaching_the_same_object_again_only_moves_its_deadline_later(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    owner = (await add_user(account_db)).id
    profile = service(account_db, tmp_path)
    first_at = datetime(2026, 12, 2, 8, 0, tzinfo=UTC)
    later_at = first_at + timedelta(hours=6)
    await write(profile, owner, "initial", png())
    user = await reload_user(account_db, owner)
    reference = AvatarReference.parse(user.avatar_url)
    assert reference is not None
    await write(profile, owner, "first removal", None, first_at)

    user = await reload_user(account_db, owner)
    user.avatar_url = reference.encode()
    await account_db.commit()
    await write(profile, owner, "second removal", None, later_at)
    [candidate] = await candidates(account_db, owner)

    assert candidate.object_key == reference.object_key
    assert candidate.detached_at == later_at
    assert candidate.eligible_at == later_at + timedelta(hours=24)


async def test_earlier_or_equal_retry_never_moves_the_candidate_deadline_earlier(
    account_db: AsyncSession,
) -> None:
    owner = (await add_user(account_db)).id
    object_key = f"{'a' * 32}-{'b' * 32}"
    detached_at = datetime(2026, 12, 2, 8, 0, tzinfo=UTC)
    repository = AsyncAvatarReclaimRepository(account_db)
    account = await locked(account_db, owner)

    await repository.upsert(
        account,
        object_key,
        detached_at,
        detached_at + timedelta(hours=24),
    )
    await repository.upsert(
        account,
        object_key,
        detached_at - timedelta(hours=5),
        detached_at + timedelta(hours=19),
    )
    await repository.upsert(
        account,
        object_key,
        detached_at,
        detached_at + timedelta(hours=24),
    )
    await account_db.commit()
    [candidate] = await candidates(account_db, owner)

    assert candidate.object_key == object_key
    assert candidate.detached_at == detached_at
    assert candidate.eligible_at == detached_at + timedelta(hours=24)
