"""Avatar policies validate complete containers and expose only owner-bound versions."""

from io import BytesIO
from pathlib import Path
from uuid import uuid4

import pytest

from app.core.clock import utc_now
from app.core.config import DatabaseSettings
from app.core.db import Base, create_engine, create_sessionmaker
from app.core.upload_storage import (
    UploadBatch,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)
from app.modules.account.schemas import ProfileUpdateRequest
from app.modules.account.service import avatar
from app.modules.account.service.email_change import EmailChangePolicy
from app.modules.account.service.profile import ProfileService
from tests.factories.accounts import add_user, reload_user
from tests.support.avatars import JPEG, WEBP, png, png_chunk

LIMIT = 5 * 1024 * 1024


@pytest.mark.parametrize(
    ("name", "content", "mime"),
    [
        ("photo.JPG", JPEG, "image/jpeg"),
        ("photo.jpeg", JPEG, "image/jpeg"),
        ("avatar.webp", WEBP, "image/webp"),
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
