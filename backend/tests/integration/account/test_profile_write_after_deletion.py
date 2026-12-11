"""A profile save that resumes after its account was deleted writes nothing (both tiers).

The caller passed authorization while active, then paused (here: right before the
profile save locks the ``users`` row, after any avatar upload was staged and published).
Meanwhile an administrator deactivates and deletes the account. When the save resumes it
locks and re-reads a row that may no longer sign in, so it must refuse with ``401
AUTH_REQUIRED``, write no personal data back over the anonymised row and discard the
uploaded avatar, leaving no object outside the reclaim candidates. The pause is an
``AccountRowLock`` subclass handed to the service's gate; the administrator's
writes run on their own session; nothing in ``app`` is patched.
"""

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.auth import AuthenticationRequiredError, Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.core.upload_storage import UploadStorage
from app.modules.account.models import AccountAvatarReclaimCandidate
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.schemas import ProfileUpdateRequest
from app.modules.account.service import SessionService, UserAdminService, UserDeletionService
from app.modules.account.service.account_gate import AccountWriteGate
from app.modules.account.service.email_change import EmailChangePolicy
from app.modules.account.service.profile import ProfileService
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user, reload_user
from tests.support.avatars import png

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
NOW = datetime(2026, 12, 7, 3, 0, tzinfo=UTC)


class PausingLock(AccountRowLock):
    """Runs ``before_lock`` once, right before the first lock, then locks as usual."""

    def __init__(self, session: AsyncSession, before_lock: Callable[[], Awaitable[None]]):
        super().__init__(session)
        self._before_lock: Callable[[], Awaitable[None]] | None = before_lock

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        """Hand control to ``before_lock`` the first time, then lock."""
        if self._before_lock is not None:
            pending, self._before_lock = self._before_lock, None
            await pending()
        return await super().acquire(user_id)


def _files(root: Path) -> list[Path]:
    return [path for path in root.rglob("*") if path.is_file()] if root.exists() else []


@pytest.mark.parametrize("with_avatar", [True, False], ids=["avatar", "fields-only"])
async def test_a_save_resumed_after_the_deletion_writes_nothing(
    audit_db: AsyncSession, tmp_path: Path, with_avatar: bool
) -> None:
    admin = await add_user(audit_db, email="admin@example.com", role="super_admin")
    ann = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    admin_principal = Principal(user_id=admin.id, session_id=admin.id, role="super_admin")
    ann_id = ann.id
    factory = async_sessionmaker(audit_db.bind, expire_on_commit=False)
    root = tmp_path / "uploads"

    async def admin_deactivates_and_deletes() -> None:
        async with factory() as db:
            sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
            await UserAdminService(db, sessions=sessions, mail_configured=False).set_status(
                admin_principal, ann_id, active=False
            )
            await UserDeletionService(db, sessions=sessions).delete(admin_principal, ann_id)

    async with factory() as db:
        profile = ProfileService(
            db,
            policy=EmailChangePolicy(),
            email_change_available=False,
            storage=UploadStorage(root),
            gate=AccountWriteGate(db, lock=PausingLock(db, admin_deactivates_and_deletes)),
        )
        fields = ProfileUpdateRequest.model_validate({"name": "Ann L.", "contactInfo": "Line: ann"})
        with pytest.raises(AuthenticationRequiredError):
            if with_avatar:
                await profile.update_avatar(ann_id, fields, (BytesIO(png()), "a.png"), NOW)
            else:
                await profile.update(ann_id, fields.name, fields.contact_info, NOW)

    stored = await reload_user(audit_db, ann_id)
    assert stored.anonymized_at is not None
    assert (stored.name, stored.email, stored.contact_info, stored.avatar_url) == (
        "已刪除的使用者",
        f"deleted-{ann_id}@invalid",
        "",
        None,
    )
    assert _files(root) == []
    candidates = await audit_db.execute(
        select(AccountAvatarReclaimCandidate).where(AccountAvatarReclaimCandidate.user_id == ann_id)
    )
    assert list(candidates.scalars()) == []
