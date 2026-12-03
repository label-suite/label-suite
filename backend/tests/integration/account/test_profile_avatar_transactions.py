"""Profile writes serialize on the account and keep committed file references readable."""

import asyncio
import sqlite3
from io import BytesIO
from pathlib import Path
from uuid import UUID

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.clock import utc_now
from app.core.upload_storage import UploadStorage, UploadStorageError
from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.modules.account.schemas import ProfileUpdateRequest
from app.modules.account.service.avatar import AvatarReference, avatar_scope
from app.modules.account.service.email_change import EmailChangePolicy
from app.modules.account.service.errors import AccountUpdateConflictError
from app.modules.account.service.profile import ProfileService
from tests.factories.accounts import add_user, reload_user
from tests.support.avatars import png

pytestmark = pytest.mark.integration


def service(db: AsyncSession, root: Path) -> ProfileService:
    return ProfileService(
        db, policy=EmailChangePolicy(), email_change_available=False, storage=UploadStorage(root)
    )


async def write(profile: ProfileService, owner: UUID, name: str, image: bytes | None) -> None:
    fields = ProfileUpdateRequest.model_validate({"name": name, "contactInfo": name})
    upload = (BytesIO(image), "photo.png") if image is not None else None
    await profile.update_avatar(owner, fields, upload, utc_now())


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


async def test_database_lock_rejection_discards_only_the_losing_batch(
    account_db: AsyncSession, migrated_engine: AsyncEngine, tmp_path: Path
) -> None:
    owner = (await add_user(account_db)).id
    await write(service(account_db, tmp_path), owner, "original", png())
    async with AsyncSession(migrated_engine) as locker:
        assert await UserRepository(locker).lock(owner)
        if migrated_engine.dialect.name == "postgresql":
            await account_db.execute(select(func.set_config("lock_timeout", "100ms", True)))
        with pytest.raises(AccountUpdateConflictError):
            await write(service(account_db, tmp_path), owner, "losing", png(7))
    assert await stored(account_db, owner, tmp_path) == ("original", "original", png())
    assert published_bytes(tmp_path) == [png()]


def published_bytes(root: Path) -> list[bytes]:
    return sorted(path.read_bytes() for path in root.glob("profile-avatar/*/*/objects/*"))
