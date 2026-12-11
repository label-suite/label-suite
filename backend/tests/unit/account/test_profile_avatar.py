"""Avatar policies validate complete containers and expose only owner-bound versions."""

import struct
import uuid
import zlib
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path
from typing import cast
from uuid import uuid4

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.core.config import DatabaseSettings
from app.core.db import Base, create_engine, create_sessionmaker
from app.core.upload_storage import (
    UploadBatch,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)
from app.modules.account.models import AccountAvatarReclaimCandidate
from app.modules.account.repository import AsyncAvatarReclaimRepository, LockedAccount
from app.modules.account.schemas import ProfileUpdateRequest
from app.modules.account.service import avatar
from app.modules.account.service.avatar_reclaim import AvatarReclaimPolicy
from app.modules.account.service.email_change import EmailChangePolicy
from app.modules.account.service.profile import ProfileService
from tests.factories.accounts import add_user, reload_user
from tests.support.avatars import ANIMATED_WEBP, EXTENDED_WEBP, JPEG, WEBP, png, png_chunk

LIMIT = 5 * 1024 * 1024


class _CandidateRecorder:
    def __init__(self) -> None:
        self.calls: list[tuple[LockedAccount, str, datetime, datetime]] = []

    async def upsert(
        self,
        account: LockedAccount,
        object_key: str,
        detached_at: datetime,
        eligible_at: datetime,
    ) -> None:
        self.calls.append((account, object_key, detached_at, eligible_at))


@pytest.mark.parametrize(
    ("name", "content", "mime"),
    [
        ("photo.JPG", JPEG, "image/jpeg"),
        ("photo.jpeg", JPEG, "image/jpeg"),
        ("marker-fill.jpeg", JPEG[:2] + b"\xff" + JPEG[2:], "image/jpeg"),
        ("avatar.webp", WEBP, "image/webp"),
        ("alpha.webp", EXTENDED_WEBP, "image/webp"),
        ("animation.webp", ANIMATED_WEBP, "image/webp"),
        ("wide.PNG", png(32768), "image/png"),
        ("limit.png", png(size=LIMIT), "image/png"),
    ],
)
def test_recognized_original_is_readable_only_under_its_own_reference(
    tmp_path: Path, name: str, content: bytes, mime: str
) -> None:
    owner = uuid4()
    store = UploadStorage(tmp_path)
    batch = store.begin(avatar.avatar_scope(owner))
    saved = batch.stage(BytesIO(content), name, avatar.AVATAR_POLICY)
    batch.publish()
    reference = avatar.AvatarReference.from_upload(saved)
    assert avatar.AvatarReference.parse(reference.encode()) == reference
    assert reference.media_type == mime
    assert avatar.avatar_url(owner, reference.encode()) != avatar.avatar_url(
        uuid4(), reference.encode()
    )
    assert saved.object_key not in reference.url(owner)
    with store.open(avatar.avatar_scope(owner), reference.object_key) as source:
        assert source.read() == content


def webp_with_chunk(kind: bytes, data: bytes) -> bytes:
    """Build a RIFF container with correct outer lengths around one test chunk."""
    chunk = struct.pack("<4sI", kind, len(data)) + data + bytes(len(data) % 2)
    return b"RIFF" + struct.pack("<I", 4 + len(chunk)) + b"WEBP" + chunk


@pytest.mark.parametrize(
    ("filename", "content"),
    [
        ("empty.jpg", b""),
        ("mismatch.jpg", png()),
        ("fake.webp", b"RIFFxxxxWEBP"),
        ("fake.jpg", b"\xff\xd8hello\xff\xd9"),
        ("fake.png", b"\x89PNG\r\n\x1a\njunk"),
        ("truncated.jpeg", JPEG[:-4]),
        ("truncated.webp", WEBP[:-2]),
        ("truncated.png", png()[:-1]),
        ("missing-end.png", png()[:-12]),
        ("partial-next-chunk.png", png()[:-12] + b"\x00\x00"),
        ("short-header.png", png()[:20]),
        (
            "extra-zlib-data.png",
            png()[:33] + png_chunk(b"IDAT", zlib.compress(b"\x00\xff") + b"x") + png()[-12:],
        ),
        ("short-segment.jpg", b"\xff\xd8\xff\xe0\x00\x01"),
        ("incomplete-segment.jpg", JPEG[:12]),
        ("unexpected-restart.jpg", b"\xff\xd8\xff\xd0"),
        ("missing-frame-components.jpg", b"\xff\xd8\xff\xc0\x00\x08\x08\x00\x01\x00\x01\x00"),
        ("scan-without-frame.jpg", b"\xff\xd8" + JPEG[JPEG.index(b"\xff\xda") :]),
        ("wrong-container.webp", png()),
        ("chunk-overrun.webp", WEBP.replace(b"VP8L\x11", b"VP8L\x20", 1)),
        ("invalid-lossless-signature.webp", WEBP.replace(b"\x2f", b"\x20", 1)),
        ("invalid-keyframe.webp", EXTENDED_WEBP.replace(b"\x9d\x01\x2a", bytes(3), 1)),
        ("incomplete-frame.webp", webp_with_chunk(b"ANMF", bytes(15))),
        ("frame-without-image.webp", webp_with_chunk(b"ANMF", bytes(16) + b"ALPH" + bytes(4))),
        ("bad-data.png", png()[:33] + png_chunk(b"IDAT", b"not compressed pixels") + png()[-12:]),
        ("crc.png", png()[:-1] + b"\0"),
        ("../bad.png", png()),
        ("file.gif", png()),
        ("large.png", png(size=LIMIT + 1)),
    ],
)
def test_invalid_file_is_rejected(tmp_path: Path, filename: str, content: bytes) -> None:
    batch = UploadStorage(tmp_path).begin(avatar.avatar_scope(uuid4()))
    with pytest.raises(UploadValidationError):
        batch.stage(BytesIO(content), filename, avatar.AVATAR_POLICY)
    batch.rollback()


@pytest.mark.parametrize(
    "legacy", [None, "", "https://example.org/a.png", "../avatar.png", "png:abcd"]
)
def test_unrecognized_legacy_references_have_no_projection(legacy: str | None) -> None:
    assert avatar.avatar_url(uuid4(), legacy) is None


async def _candidate_object_key(db: AsyncSession, owner: uuid.UUID) -> str:
    return (
        await db.execute(
            select(AccountAvatarReclaimCandidate.object_key).where(
                AccountAvatarReclaimCandidate.user_id == owner
            )
        )
    ).scalar_one()


async def test_retain_failure_preserves_the_committed_profile_and_both_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "unit.db"))
    storage = UploadStorage(tmp_path / "uploads")
    sessions = create_sessionmaker(engine)

    def fail_retain(batch: UploadBatch) -> None:
        raise UploadStorageError("retain_failed")

    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with sessions() as db:
            owner = (await add_user(db, plain=None)).id
            profile = ProfileService(
                db, policy=EmailChangePolicy(), email_change_available=False, storage=storage
            )
            original = ProfileUpdateRequest.model_validate(
                {"name": "Original", "contactInfo": "first"}
            )
            await profile.update_avatar(owner, original, (BytesIO(png()), "old.png"), utc_now())
            old_ref = avatar.AvatarReference.parse((await reload_user(db, owner)).avatar_url)
            monkeypatch.setattr(UploadBatch, "retain", fail_retain)
            changed = ProfileUpdateRequest.model_validate(
                {"name": "Changed", "contactInfo": "last"}
            )
            with pytest.raises(UploadStorageError, match="retain_failed"):
                await profile.update_avatar(owner, changed, (BytesIO(png(7)), "new.png"), utc_now())
            assert await _candidate_object_key(db, owner) == old_ref.object_key
        async with sessions() as independent:
            user = await reload_user(independent, owner)
            new_ref = avatar.AvatarReference.parse(user.avatar_url)
            assert (user.name, user.contact_info) == ("Changed", "last")
            assert new_ref != old_ref
            for ref, expected in [(old_ref, png()), (new_ref, png(7))]:
                assert ref is not None
                with storage.open(avatar.avatar_scope(owner), ref.object_key) as stream:
                    assert stream.read() == expected
    finally:
        await engine.dispose()


async def test_profile_uses_the_injected_avatar_reclaim_retention(tmp_path: Path) -> None:
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "policy.db"))
    storage = UploadStorage(tmp_path / "uploads")
    sessions = create_sessionmaker(engine)
    recorder = _CandidateRecorder()
    detached_at = datetime(2026, 12, 3, 8, 0, tzinfo=UTC)

    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with sessions() as db:
            owner = (await add_user(db, plain=None)).id
            profile = ProfileService(
                db,
                policy=EmailChangePolicy(),
                email_change_available=False,
                storage=storage,
                avatar_reclaim_policy=AvatarReclaimPolicy(retention=timedelta(hours=6)),
                avatar_reclaims=cast(AsyncAvatarReclaimRepository, recorder),
            )
            fields = ProfileUpdateRequest.model_validate(
                {"name": "Avatar", "contactInfo": "policy"}
            )
            await profile.update_avatar(owner, fields, (BytesIO(png()), "old.png"), detached_at)
            await profile.update_avatar(owner, fields, (BytesIO(png(7)), "new.png"), detached_at)

        [(candidate_owner, _object_key, recorded_detached_at, eligible_at)] = recorder.calls
        assert candidate_owner.id == owner
        assert recorded_detached_at == detached_at
        assert eligible_at == detached_at + timedelta(hours=6)
    finally:
        await engine.dispose()
