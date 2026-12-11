"""Using an Email-change link after another change to the account committed (issue #1017).

Spec ``account-email-change`` "點換 Email 連結時同一帳號的其他改動先完成就依結果判斷": the
link use has read its link, and right before it locks the account another connection
commits a change to the same account. The link use then decides on what it finds inside
the lock: an administrator's Email change cancelled the pending change, so the link is
unusable (``400 ACCOUNT_LINK_UNUSABLE``); the account owner's name change leaves the link
usable, so the Email changes (``204``). Neither answers ``409``. The pause is an
``AccountRowLock`` subclass handed to the service's gate through FastAPI's dependency
override of the service itself; nothing in ``app`` is patched. Both tiers.
"""

import uuid
from collections.abc import Awaitable, Callable, Iterator
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import Authorizer, get_authorizer
from app.core.db import get_db
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service.account_gate import AccountWriteGate
from app.modules.account.service.email_change_verification import (
    EmailChangeVerificationService,
    get_email_change_verification_service,
)
from app.modules.account.service.session import SessionService, get_session_service
from tests.factories.accounts import add_user, reload_user
from tests.support.email_change import add_pending, pending_of, verify
from tests.support.profile import assert_error

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
ADMIN_SET = "admin-set@example.com"
Concurrent = Callable[[], Awaitable[None]]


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
    """Route the link use through ``PausingLock``; a test sets ``before_lock``."""
    changes: dict[str, Concurrent] = {}

    def service(
        db: Annotated[AsyncSession, Depends(get_db)],
        sessions: Annotated[SessionService, Depends(get_session_service)],
        authorizer: Annotated[Authorizer, Depends(get_authorizer)],
    ) -> EmailChangeVerificationService:
        gate = AccountWriteGate(db, lock=PausingLock(db, changes))
        return EmailChangeVerificationService(
            db, sessions=sessions, authorizer=authorizer, gate=gate
        )

    app.dependency_overrides[get_email_change_verification_service] = service
    yield changes
    app.dependency_overrides.clear()


async def test_an_administrators_email_change_first_makes_the_link_unusable(
    client: httpx.AsyncClient, account_db: AsyncSession, pending: dict[str, Concurrent]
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

    pending["before_lock"] = administrator_changes_the_email

    response = await verify(client, token)

    assert response.status_code != 409
    assert_error(response, 400, "ACCOUNT_LINK_UNUSABLE")
    assert (await reload_user(account_db, user.id)).email == ADMIN_SET


async def test_the_owners_name_change_first_leaves_the_link_usable(
    client: httpx.AsyncClient, account_db: AsyncSession, pending: dict[str, Concurrent]
) -> None:
    user = await add_user(account_db, email=EMAIL)
    token = await add_pending(account_db, user.id, NEW)

    async def owner_changes_the_name() -> None:
        await account_db.execute(update(User).where(User.id == user.id).values(name="Amy Lin"))
        await account_db.commit()

    pending["before_lock"] = owner_changes_the_name

    response = await verify(client, token)

    assert response.status_code == 204, response.text
    stored = await reload_user(account_db, user.id)
    assert (stored.email, stored.name) == (NEW, "Amy Lin")
    assert await pending_of(account_db, user.id) is None
