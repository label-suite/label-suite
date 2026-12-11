"""A re-check that fails inside the lock answers each path's own error (issue #1017, both tiers).

The gate only reports which requirement failed; each service maps it to the error the
path answered before the gate existed (decision 5). Signing in and changing the password
are interleaved with a credential change committed on another connection between the
password check and the write: the pause is a ``PasswordHasher`` subclass handed to the
service through FastAPI's dependency override of the service itself, so the real route,
authentication and database run. Every refusal's envelope has ``data: null`` and a
stock message that names neither the account nor the gate's failure. The daily reclaim still
reclaims a deleted account's candidate, since it only needs the account to exist.
"""

import json
import uuid
from collections.abc import Awaitable, Callable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

import app as app_package
from app.core.db import get_db
from app.core.passwords import PasswordHasher
from app.modules.account.models import AccountSession, User
from app.modules.account.service.lockout import LoginLockoutService, get_login_lockout_service
from app.modules.account.service.login import PasswordLoginService, get_password_login_service
from app.modules.account.service.password_change import (
    PasswordChangeService,
    get_password_change_service,
)
from app.modules.account.service.reauth_limit import ReauthLimitService, get_reauth_limit_service
from app.modules.account.service.session import SessionService, get_session_service
from tests.factories.accounts import PLAIN, add_user
from tests.support.avatar_sweeps import SweepHarness
from tests.support.browser import Browser, set_cookies
from tests.support.profile import assert_error, signed_in
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

CATALOG = frozenset(
    json.loads((Path(app_package.__file__).parent / "i18n/en/messages.json").read_text()).values()
)
"""Every English message the API can answer with."""

FAILURES = ("missing", "deleted", "inactive", "credentials_changed", "email_changed")
REPLACEMENT = "Another-Horse-8"
NOW = datetime(2026, 12, 3, 18, 0, tzinfo=UTC)
Concurrent = Callable[[], Awaitable[None]]


class InterleavingHasher(PasswordHasher):
    """A real hasher that runs ``concurrent`` once, right after the password is checked.

    Login verifies and then writes; changing the password verifies, hashes the new one
    and then writes. Both checks are done by then, and the write has not started.
    """

    def __init__(self, concurrent: Concurrent, *, on: str) -> None:
        super().__init__()
        self._concurrent: Concurrent | None = concurrent
        self._on = on

    async def _interleave(self) -> None:
        if self._concurrent is not None:
            concurrent, self._concurrent = self._concurrent, None
            await concurrent()

    async def verify(self, hashed: str, raw: str) -> bool:
        """Verify, then let the concurrent change commit when pausing on ``verify``."""
        result = await super().verify(hashed, raw)
        if self._on == "verify":
            await self._interleave()
        return result

    async def hash(self, raw: str) -> str:
        """Hash, then let the concurrent change commit when pausing on ``hash``."""
        result = await super().hash(raw)
        if self._on == "hash":
            await self._interleave()
        return result


def _change_password_elsewhere(engine: AsyncEngine, user_id: uuid.UUID) -> Concurrent:
    async def change() -> None:
        async with async_sessionmaker(engine)() as other:
            new_hash = await PasswordHasher().hash("Changed-Elsewhere-9")
            await other.execute(
                update(User)
                .where(User.id == user_id)
                .values(
                    hashed_password=new_hash,
                    credential_version=User.credential_version + 1,
                )
            )
            await other.commit()

    return change


def _assert_opaque(response: httpx.Response, status: int, code: str, user_id: uuid.UUID) -> None:
    body = assert_error(response, status, code)
    assert body["data"] is None
    message = body["message"]
    assert str(user_id) not in message and user_id.hex not in message
    # The path's own stock message, nothing appended: a gate failure can only appear in it
    # as a word of that stock text ("Account deleted"), never as the gate's report.
    assert message in CATALOG
    assert not [failure for failure in FAILURES if "_" in failure and failure in message]


@pytest.fixture
def interleaved(app: FastAPI) -> Iterator[dict[str, Concurrent]]:
    """Route both services through ``InterleavingHasher``; tests set the concurrent change."""
    pending: dict[str, Concurrent] = {}

    async def noop() -> None:
        return None

    def login_service(
        db: Annotated[AsyncSession, Depends(get_db)],
        sessions: Annotated[SessionService, Depends(get_session_service)],
        lockout: Annotated[LoginLockoutService, Depends(get_login_lockout_service)],
    ) -> PasswordLoginService:
        hasher = InterleavingHasher(pending.get("login", noop), on="verify")
        return PasswordLoginService(db, sessions, lockout, hasher)

    def change_service(
        db: Annotated[AsyncSession, Depends(get_db)],
        sessions: Annotated[SessionService, Depends(get_session_service)],
        reauth: Annotated[ReauthLimitService, Depends(get_reauth_limit_service)],
    ) -> PasswordChangeService:
        hasher = InterleavingHasher(pending.get("change", noop), on="hash")
        return PasswordChangeService(db, sessions=sessions, reauth=reauth, hasher=hasher)

    app.dependency_overrides[get_password_login_service] = login_service
    app.dependency_overrides[get_password_change_service] = change_service
    yield pending
    app.dependency_overrides.clear()


async def test_signing_in_while_the_password_changes_elsewhere_starts_no_session(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    interleaved: dict[str, Concurrent],
) -> None:
    user = await add_user(account_db)
    interleaved["login"] = _change_password_elsewhere(migrated_engine, user.id)

    response = await Browser(client).sign_in(user.email, PLAIN)

    _assert_opaque(response, 401, "ACCOUNT_INVALID_CREDENTIALS", user.id)
    assert not set_cookies(response)
    count = select(func.count()).select_from(AccountSession)
    assert (await account_db.execute(count)).scalar_one() == 0


async def test_changing_the_password_while_it_changes_elsewhere_is_a_conflict(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    migrated_engine: AsyncEngine,
    interleaved: dict[str, Concurrent],
) -> None:
    browser, user = await signed_in(client, account_db)
    interleaved["change"] = _change_password_elsewhere(migrated_engine, user.id)
    body = {"currentPassword": PLAIN, "newPassword": REPLACEMENT}

    response = await browser.request("PUT", "/api/v1/current-password", json=body, csrf=True)

    _assert_opaque(response, 409, "ACCOUNT_UPDATE_CONFLICT", user.id)
    stored = await account_db.execute(
        select(User.credential_version)
        .where(User.id == user.id)
        .execution_options(populate_existing=True)
    )
    assert stored.scalar_one() == user.credential_version + 1


async def test_editing_a_deleted_account_answers_user_deleted(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    gone = await add_user(audit_db, email="gone@example.com", anonymized=True, is_active=False)
    body = {"name": "Ann", "email": "ann@example.com", "role": "user"}

    response = await browser.request("PUT", user_path(gone.id), json=body, csrf=True)

    _assert_opaque(response, 409, "ACCOUNT_USER_DELETED", gone.id)


async def test_editing_an_account_that_does_not_exist_answers_not_found(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    missing = uuid.uuid4()
    body = {"name": "Ann", "email": "ann@example.com", "role": "user"}

    response = await browser.request("PUT", user_path(missing), json=body, csrf=True)

    _assert_opaque(response, 404, "NOT_FOUND", missing)


async def test_the_daily_reclaim_still_reclaims_a_deleted_accounts_candidate(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    key = sweeps.save(user.id)
    sweeps.sweep(clock=lambda: NOW)
    await account_db.execute(
        update(User)
        .where(User.id == user.id)
        .values(anonymized_at=NOW, anonymized_code="ABC234", is_active=False)
    )
    await account_db.commit()

    reclaimed, _ = sweeps.daily(NOW + timedelta(days=1))

    assert reclaimed.deleted == 1
    assert not sweeps.exists(user.id, key)
