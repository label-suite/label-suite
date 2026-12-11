"""Using an Email-change link after another change to the account committed (issue #1017).

Spec ``account-email-change`` "點換 Email 連結時同一帳號的其他改動先完成就依結果判斷": the
link use has read its link, and right before it locks the account another connection
commits a change to the same account. The link use then decides on what it finds inside
the lock: an administrator's Email change cancelled the pending change, so the link is
unusable (``LinkUnusableError``, ``400 ACCOUNT_LINK_UNUSABLE``); the owner's name change
leaves the link usable, so the Email changes (``204``). Neither is a conflict
(``409``). ``EmailChangeVerificationService`` is built directly with a gate whose
``AccountRowLock`` subclass runs the change right before the lock, through the
constructor (testing-agent-rules T6). Both tiers.
"""

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

import pytest
from pydantic import SecretStr
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service import (
    EmailChangeVerificationService,
    LinkUnusableError,
    SessionService,
)
from app.modules.account.service.account_gate import AccountWriteGate
from tests.conftest import TEST_AUTH_SECRET
from tests.factories.accounts import add_user, reload_user
from tests.support.authz import matrix_authorizer
from tests.support.email_change import add_pending, pending_of

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
ADMIN_SET = "admin-set@example.com"
KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
Concurrent = Callable[[], Awaitable[None]]


class PausingLock(AccountRowLock):
    """Runs ``before_lock`` once, right before the account is locked."""

    def __init__(self, session: AsyncSession, before_lock: Concurrent) -> None:
        super().__init__(session)
        self._before_lock: Concurrent | None = before_lock

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        if self._before_lock is not None:
            pending, self._before_lock = self._before_lock, None
            await pending()
        return await super().acquire(user_id)


async def _verify(engine: AsyncEngine, token: str, before_lock: Concurrent) -> None:
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
        service = EmailChangeVerificationService(
            db,
            sessions=sessions,
            authorizer=matrix_authorizer(),
            gate=AccountWriteGate(db, lock=PausingLock(db, before_lock)),
        )
        await service.verify(token, None, datetime.now(UTC))


async def test_an_administrators_email_change_first_makes_the_link_unusable(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    user = await add_user(account_db, email=EMAIL)
    token = await add_pending(account_db, user.id, NEW)

    async def administrator_changes_the_email() -> None:
        await account_db.execute(
            update(User)
            .where(User.id == user.id)
            .values(email=ADMIN_SET, credential_version=User.credential_version + 1)
        )
        await account_db.execute(
            delete(AccountEmailChangeRequest).where(AccountEmailChangeRequest.user_id == user.id)
        )
        await account_db.commit()

    with pytest.raises(LinkUnusableError):
        await _verify(migrated_engine, token, administrator_changes_the_email)

    assert (await reload_user(account_db, user.id)).email == ADMIN_SET


async def test_the_owners_name_change_first_leaves_the_link_usable(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    user = await add_user(account_db, email=EMAIL)
    token = await add_pending(account_db, user.id, NEW)

    async def owner_changes_the_name() -> None:
        await account_db.execute(update(User).where(User.id == user.id).values(name="Amy Lin"))
        await account_db.commit()

    await _verify(migrated_engine, token, owner_changes_the_name)

    stored = await reload_user(account_db, user.id)
    assert (stored.email, stored.name) == (NEW, "Amy Lin")
    assert await pending_of(account_db, user.id) is None
