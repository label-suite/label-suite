"""A resend re-checks the account inside its lock before rotating the link (issue #1017).

Spec ``account-email-change`` "重新寄送驗證信時帳號剛被停用／刪除": the resend has read the
pending change, and right before it locks the account another connection deactivates or
deletes the account and commits. The resend answers ``401 AUTH_REQUIRED``: the link is
not rotated, the hourly count is not taken and no mail is queued. The pause is an
``AccountRowLock`` subclass handed to the service's gate through FastAPI's dependency
override of the service itself; nothing in ``app`` is patched. Both tiers.
"""

import uuid
from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, datetime, timedelta
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI, Request
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.modules.account.models import AccountEmailChangeRequest, User
from app.modules.account.repository import LockedAccount
from app.modules.account.repository.account_lock import AccountRowLock
from app.modules.account.service.account_gate import AccountWriteGate
from app.modules.account.service.email_change import (
    EmailChangePolicy,
    EmailChangeService,
    get_email_change_service,
)
from app.modules.account.service.email_change_limit import (
    EmailChangeLimitService,
    get_email_change_limit_service,
)
from app.modules.account.service.email_change_mail import EmailChangeMailComposer
from app.modules.account.service.reauth_limit import ReauthLimitService, get_reauth_limit_service
from tests.support.email_change import email_change_mails, pending_of, resend, rewind, submit
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, signed_in

pytestmark = pytest.mark.integration

EMAIL = "amy@example.com"
NEW = "new@example.com"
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
def pending(registration_app: FastAPI) -> Iterator[dict[str, Concurrent]]:
    """Build the production service with ``PausingLock``; a test sets ``before_lock``."""
    changes: dict[str, Concurrent] = {}

    def service(
        request: Request,
        db: Annotated[AsyncSession, Depends(get_db)],
        reauth: Annotated[ReauthLimitService, Depends(get_reauth_limit_service)],
        limit: Annotated[EmailChangeLimitService, Depends(get_email_change_limit_service)],
    ) -> EmailChangeService:
        base_url = request.app.state.settings.public_base_url
        return EmailChangeService(
            db,
            policy=EmailChangePolicy(),
            reauth=reauth,
            limit=limit,
            composer=EmailChangeMailComposer(base_url),
            mail=request.app.state.mail_service,
            gate=AccountWriteGate(db, lock=PausingLock(db, changes)),
        )

    registration_app.dependency_overrides[get_email_change_service] = service
    yield changes
    registration_app.dependency_overrides.clear()


def _ended_elsewhere(db: AsyncSession, user_id: uuid.UUID, *, deleted: bool) -> Concurrent:
    """Deactivate the account, or delete it the way a deletion does, and commit."""

    async def change() -> None:
        values: dict[str, object] = {"is_active": False}
        if deleted:
            values |= {"anonymized_at": datetime.now(UTC), "anonymized_code": "ABC234"}
            await db.execute(
                delete(AccountEmailChangeRequest).where(
                    AccountEmailChangeRequest.user_id == user_id
                )
            )
        await db.execute(update(User).where(User.id == user_id).values(**values))
        await db.commit()

    return change


@pytest.mark.parametrize("deleted", [False, True], ids=["deactivated", "deleted"])
async def test_a_resend_for_an_account_just_ended_rotates_and_sends_nothing(
    registration_client: httpx.AsyncClient,
    registration_app: FastAPI,
    account_db: AsyncSession,
    publish: PublishSpy,
    pending: dict[str, Concurrent],
    deleted: bool,
) -> None:
    browser, user = await signed_in(registration_client, account_db, email=EMAIL)
    assert (await submit(browser, NEW)).status_code == 201
    await rewind(account_db, user.id, timedelta(seconds=61))
    before = await pending_of(account_db, user.id)
    assert before is not None
    held_hash = before.token_hash
    hits = len(registration_app.state.email_change_limit_store.hits)
    mails = len(email_change_mails(publish))
    pending["before_lock"] = _ended_elsewhere(account_db, user.id, deleted=deleted)

    response = await resend(browser)

    body = assert_error(response, 401, "AUTH_REQUIRED")
    assert body["data"] is None
    after = await pending_of(account_db, user.id)
    if deleted:
        assert after is None
    else:
        assert after is not None and after.token_hash == held_hash
    assert len(registration_app.state.email_change_limit_store.hits) == hits
    assert len(email_change_mails(publish)) == mails
