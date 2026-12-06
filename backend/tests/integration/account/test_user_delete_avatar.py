"""A deleted account's avatar file goes with the next daily reclaim (task 3.4).

Spec ``account-retention`` "帳號刪除的頭像由下一次每日工作回收": the deletion clears the
avatar reference and leaves a candidate that is due at the deletion's moment; the file
stays until the daily reclaim runs, one minute later here, and then it and the candidate
are gone while another account's avatar is untouched. The deletion runs on the service
with an injected clock, the reclaim on the worker's session as the daily job does.
"""

import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import Principal
from app.core.celery_app import LabelSuiteCelery, create_celery_app, database_of, worker_session
from app.core.config import WorkerSettings
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.core.upload_storage import UploadNotFoundError, UploadStorage
from app.modules.account.models import AccountAvatarReclaimCandidate
from app.modules.account.service import SessionService, UserDeletionService
from app.modules.account.service.avatar import AVATAR_POLICY, AvatarReference, avatar_scope
from app.modules.account.service.avatar_reclaim import AvatarReclaimService
from tests.conftest import TEST_AUTH_SECRET, make_test_database_settings
from tests.factories.accounts import add_user, reload_user
from tests.support.avatars import png

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 6, 3, 15, tzinfo=UTC)
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))


@pytest.fixture
def worker(tmp_path: Path, audit_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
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


def _save(storage: UploadStorage, owner: uuid.UUID) -> AvatarReference:
    batch = storage.begin(avatar_scope(owner))
    saved = batch.stage(BytesIO(png()), "avatar.png", AVATAR_POLICY)
    batch.publish()
    batch.retain()
    return AvatarReference.from_upload(saved)


def _exists(storage: UploadStorage, owner: uuid.UUID, reference: AvatarReference) -> bool:
    try:
        with storage.open(avatar_scope(owner), reference.object_key) as stream:
            return stream.read() == png()
    except UploadNotFoundError:
        return False


async def test_a_deleted_accounts_avatar_goes_with_the_next_daily_reclaim(
    worker: LabelSuiteCelery, audit_db: AsyncSession, tmp_path: Path
) -> None:
    storage = UploadStorage(tmp_path / "uploads")
    actor = await add_user(audit_db, email="admin@example.com", role="super_admin")
    b = await add_user(audit_db, email="ann@example.com", is_active=False)
    other = await add_user(audit_db, email="other@example.com")
    b_avatar, other_avatar = _save(storage, b.id), _save(storage, other.id)
    b.avatar_url, other.avatar_url = b_avatar.encode(), other_avatar.encode()
    await audit_db.commit()
    sessions = SessionService(audit_db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    principal = Principal(user_id=actor.id, session_id=actor.id, role="super_admin")

    await UserDeletionService(audit_db, sessions=sessions, clock=lambda: NOW).delete(
        principal, b.id
    )

    assert (await reload_user(audit_db, b.id)).avatar_url is None
    assert _exists(storage, b.id, b_avatar)
    with worker_session(worker) as db:
        outcome = AvatarReclaimService(
            db, storage=storage, clock=lambda: NOW + timedelta(minutes=1)
        ).reclaim()
    assert outcome.deleted == 1
    assert not _exists(storage, b.id, b_avatar)
    candidates = await audit_db.execute(select(AccountAvatarReclaimCandidate.user_id))
    assert list(candidates.scalars()) == []
    assert _exists(storage, other.id, other_avatar)
    assert (await reload_user(audit_db, other.id)).avatar_url == other_avatar.encode()
