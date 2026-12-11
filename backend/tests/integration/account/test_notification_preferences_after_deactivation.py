"""Saving notification preferences re-checks the account inside its lock (issue #1017).

Spec ``notification-preferences`` "儲存通知偏好時帳號剛被停用或刪除就不寫入": the caller
passed authorization, and then, right before the save locks the account, another
connection deactivates or deletes it and commits. The save must answer ``401
AUTH_REQUIRED`` with ``data: null`` and leave every stored switch as it was. The pause is
an ``AccountRowLock`` subclass handed to the service's gate through FastAPI's dependency
override of the service itself, so the real route and authentication run; nothing in
``app`` is patched. Both tiers.
"""

import uuid
from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, datetime
from typing import Annotated, Any

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.modules.account.models import AccountNotificationPreference, User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service.account_gate import AccountWriteGate
from app.modules.account.service.notification_preferences import (
    NotificationPreferenceService,
    get_notification_preference_service,
)
from tests.support.browser import Browser
from tests.support.profile import assert_error, signed_in

pytestmark = pytest.mark.integration

PREFERENCES = "/api/v1/notification-preferences"
ORDER = (
    "annotation_completed",
    "review_completed",
    "trial_completed",
    "formal_annotation_completed",
    "annotation_list_assigned",
    "review_list_assigned",
)
Concurrent = Callable[[], Awaitable[None]]


def _events(on: bool) -> list[dict[str, Any]]:
    return [{"eventKey": key, "inAppEnabled": on, "emailEnabled": on} for key in ORDER]


class PausingLock(AccountRowLock):
    """Runs the pending concurrent change once, right before the account is locked."""

    def __init__(self, session: AsyncSession, pending: dict[str, Concurrent]) -> None:
        super().__init__(session)
        self._pending = pending

    async def acquire(self, user_id: uuid.UUID) -> LockedAccount | None:
        concurrent = self._pending.pop("before_lock", None)
        if concurrent is not None:
            await concurrent()
        return await super().acquire(user_id)


@pytest.fixture
def pending(app: FastAPI) -> Iterator[dict[str, Concurrent]]:
    """Route the service through ``PausingLock``; a test sets ``before_lock``."""
    changes: dict[str, Concurrent] = {}

    def service(db: Annotated[AsyncSession, Depends(get_db)]) -> NotificationPreferenceService:
        return NotificationPreferenceService(
            db, gate=AccountWriteGate(db, lock=PausingLock(db, changes))
        )

    app.dependency_overrides[get_notification_preference_service] = service
    yield changes
    app.dependency_overrides.clear()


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
    return [tuple(row) for row in result]  # type: ignore[misc]


def _change_elsewhere(db: AsyncSession, user_id: uuid.UUID, **values: object) -> Concurrent:
    async def change() -> None:
        await db.execute(update(User).where(User.id == user_id).values(**values))
        await db.commit()

    return change


async def _save(browser: Browser, on: bool) -> httpx.Response:
    return await browser.request("PUT", PREFERENCES, json={"events": _events(on)}, csrf=True)


@pytest.mark.parametrize(
    "values",
    [
        {"is_active": False},
        {"is_active": False, "anonymized_at": datetime.now(UTC), "anonymized_code": "ABC234"},
    ],
    ids=["deactivated", "deleted"],
)
async def test_a_save_after_the_account_ended_writes_nothing(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    pending: dict[str, Concurrent],
    values: dict[str, object],
) -> None:
    browser, user = await signed_in(client, account_db)
    assert (await _save(browser, True)).status_code == 200
    before = await _stored(account_db, user.id)
    pending["before_lock"] = _change_elsewhere(account_db, user.id, **values)

    response = await _save(browser, False)

    body = assert_error(response, 401, "AUTH_REQUIRED")
    assert body["data"] is None
    assert await _stored(account_db, user.id) == before
    assert len(before) == len(ORDER)


async def test_a_save_while_the_account_may_sign_in_writes_as_usual(
    client: httpx.AsyncClient, account_db: AsyncSession, pending: dict[str, Concurrent]
) -> None:
    browser, user = await signed_in(client, account_db)

    response = await _save(browser, False)

    assert response.status_code == 200, response.text
    assert await _stored(account_db, user.id) == sorted((key, False, False) for key in ORDER)
