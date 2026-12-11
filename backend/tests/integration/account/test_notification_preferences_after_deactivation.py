"""Saving notification preferences re-checks the account inside its lock (issue #1017).

Spec ``notification-preferences`` "儲存通知偏好時帳號剛被停用或刪除就不寫入": the caller
passed authorization, and then, right before the save locks the account, another
connection deactivates or deletes it and commits. The save must refuse with
``AuthenticationRequiredError`` (``401 AUTH_REQUIRED``) and leave every stored switch as
it was. ``NotificationPreferenceService`` is built directly with a gate whose
``AccountRowLock`` subclass runs the other connection's change right before the lock,
passed through the constructor (testing-agent-rules T6); nothing in ``app`` is patched.
Both tiers.
"""

import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

import pytest
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.auth import AuthenticationRequiredError
from app.modules.account.models import AccountNotificationPreference, User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.schemas import NotificationPreferenceItem
from app.modules.account.service.account_gate import AccountWriteGate
from app.modules.account.service.notification_preferences import NotificationPreferenceService
from tests.factories.accounts import add_user

pytestmark = pytest.mark.integration

ORDER = (
    "annotation_completed",
    "review_completed",
    "trial_completed",
    "formal_annotation_completed",
    "annotation_list_assigned",
    "review_list_assigned",
)
Concurrent = Callable[[], Awaitable[None]]


class PausingLock(AccountRowLock):
    """Runs ``before_lock`` once, right before the account is locked."""

    def __init__(self, session: AsyncSession, before_lock: Concurrent | None) -> None:
        super().__init__(session)
        self._before_lock = before_lock

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        if self._before_lock is not None:
            pending, self._before_lock = self._before_lock, None
            await pending()
        return await super().acquire(user_id)


def _items(on: bool) -> list[NotificationPreferenceItem]:
    return [
        NotificationPreferenceItem.model_validate(
            {"eventKey": key, "inAppEnabled": on, "emailEnabled": on}
        )
        for key in ORDER
    ]


async def _save(
    engine: AsyncEngine, user_id: uuid.UUID, on: bool, before: Concurrent | None
) -> None:
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        gate = AccountWriteGate(db, lock=PausingLock(db, before))
        await NotificationPreferenceService(db, gate=gate).replace(user_id, _items(on))


async def _stored(db: AsyncSession, user_id: uuid.UUID) -> list[tuple[str, bool, bool]]:
    result = await db.execute(
        select(
            AccountNotificationPreference.event_key,
            AccountNotificationPreference.in_app_enabled,
            AccountNotificationPreference.email_enabled,
        )
        .where(AccountNotificationPreference.user_id == user_id)
        .order_by(AccountNotificationPreference.event_key)
        .execution_options(populate_existing=True)
    )
    return [(key, in_app, email) for key, in_app, email in result]


def _ended(db: AsyncSession, user_id: uuid.UUID, **values: object) -> Concurrent:
    async def change() -> None:
        await db.execute(update(User).where(User.id == user_id).values(**values))
        await db.commit()

    return change


@pytest.mark.parametrize(
    "values",
    [
        {"is_active": False},
        {"is_active": False, "anonymized_at": datetime.now(UTC), "anonymized_code": "ABC234"},
    ],
    ids=["deactivated", "deleted"],
)
async def test_a_save_after_the_account_ended_writes_nothing(
    account_db: AsyncSession, migrated_engine: AsyncEngine, values: dict[str, object]
) -> None:
    user = await add_user(account_db)
    await _save(migrated_engine, user.id, True, None)
    before = await _stored(account_db, user.id)

    with pytest.raises(AuthenticationRequiredError):
        await _save(migrated_engine, user.id, False, _ended(account_db, user.id, **values))

    assert len(before) == len(ORDER)
    assert await _stored(account_db, user.id) == before


async def test_a_save_while_the_account_may_sign_in_writes_as_usual(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    user = await add_user(account_db)

    await _save(migrated_engine, user.id, False, None)

    assert await _stored(account_db, user.id) == sorted((key, False, False) for key in ORDER)
