"""Integration tests for what a deletion clears (spec 06-01, account-deletion task 3.3).

In the deletion's one transaction: the name, the Email, the contact info, the avatar
reference, the Google link and its Email, the local password, a pending Email change,
open password links and the source of every session; every session is ended and the
deletion is recorded in ``user_deletion_request``. The notification switches stay. The
avatar file itself is left to the daily reclaim through a candidate that is due at once.
The production app with Google configured proves the released Google account no longer
signs in.
"""

from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import (
    AccountAvatarReclaimCandidate,
    AccountNotificationPreference,
    AccountSession,
    User,
    UserDeletionRequest,
)
from tests.factories.accounts import add_password_link, add_user, reload_user, sessions_of
from tests.support.browser import Browser
from tests.support.email_change import add_pending, pending_of
from tests.support.google_oidc import FakeGoogle
from tests.support.password_reset import check_link, link_by_value
from tests.support.profile import assert_error, set_user
from tests.support.registration import serve
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

AVATAR_KEY = f"{'a' * 32}-{'b' * 32}"


@pytest.fixture
async def google_audit_client(
    google_app: FastAPI, audit_db: AsyncSession
) -> AsyncIterator[httpx.AsyncClient]:
    async with serve(google_app) as http:
        yield http


async def _delete(browser: Browser, user_id: object) -> None:
    response = await browser.request("DELETE", user_path(user_id), csrf=True)
    assert response.status_code == 204, response.text


async def _rows[T](db: AsyncSession, model: type[T], user_id: object) -> list[T]:
    query = (
        select(model)
        .where(model.user_id == user_id)  # type: ignore[attr-defined]
        .execution_options(populate_existing=True)
    )
    return list((await db.execute(query)).scalars())


async def _full(db: AsyncSession, *, avatar_url: str) -> User:
    """An inactive account holding every kind of personal data a deletion clears."""
    user = await add_user(
        db, email="ann@example.com", name="Ann Lin", is_active=False, google_subject="g-sub-b"
    )
    await set_user(
        db,
        user.id,
        contact_info="Line: ann",
        avatar_url=avatar_url,
        google_email="ann@gmail.example",
    )
    await add_pending(db, user.id, "ann.new@example.com")
    for _ in range(3):
        db.add(
            AccountSession(
                user_id=user.id,
                started_at=user.created_at,
                last_seen_at=user.created_at,
                source_info='{"address":"203.0.113.7","userAgent":"pytest"}',
            )
        )
    for key in ("task.assigned", "review.requested"):
        db.add(
            AccountNotificationPreference(
                user_id=user.id, event_key=key, in_app_enabled=False, email_enabled=False
            )
        )
    await db.commit()
    return user


async def test_a_deletion_clears_every_other_kind_of_personal_data(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S88] Everything personal is cleared; the switches stay off."""
    browser, _ = await admin(audit_client, audit_db)
    b = await _full(audit_db, avatar_url=f"png:{AVATAR_KEY}")

    await _delete(browser, b.id)

    stored = await reload_user(audit_db, b.id)
    assert stored.anonymized_at is not None
    assert (stored.name, stored.email) == ("已刪除的使用者", f"deleted-{b.id}@invalid")
    assert (stored.contact_info, stored.avatar_url) == ("", None)
    assert (stored.google_subject, stored.google_email, stored.hashed_password) == (
        None,
        None,
        None,
    )
    assert await pending_of(audit_db, b.id) is None
    sessions = await sessions_of(audit_db, b.id)
    assert len(sessions) == 3
    assert all(s.revoked_at == stored.anonymized_at and s.source_info is None for s in sessions)
    switches = await _rows(audit_db, AccountNotificationPreference, b.id)
    assert [(s.in_app_enabled, s.email_enabled) for s in switches] == [(False, False)] * 2
    (request,) = await _rows(audit_db, UserDeletionRequest, b.id)
    assert request.requested_at == stored.anonymized_at
    (candidate,) = await _rows(audit_db, AccountAvatarReclaimCandidate, b.id)
    assert candidate.object_key == AVATAR_KEY
    assert candidate.eligible_at == candidate.detached_at == stored.anonymized_at


async def test_an_avatar_reference_that_does_not_parse_leaves_no_candidate(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    b = await _full(audit_db, avatar_url="/legacy/avatar.png")

    await _delete(browser, b.id)

    assert (await reload_user(audit_db, b.id)).avatar_url is None
    assert await _rows(audit_db, AccountAvatarReclaimCandidate, b.id) == []


async def test_a_deletion_makes_the_set_password_link_unusable(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "刪除讓設定密碼連結作廢": the link check answers ``400``."""
    browser, _ = await admin(audit_client, audit_db)
    a = await add_user(audit_db, email="ann@example.com", plain=None)
    raw = await add_password_link(audit_db, a, purpose="invite")
    deactivated = await browser.request(
        "PUT", user_path(a.id, "/account-status"), json={"status": "inactive"}, csrf=True
    )
    assert deactivated.status_code == 200, deactivated.text
    # A link left open while inactive: only the deletion can end this one.
    late = await add_password_link(audit_db, a, purpose="invite")

    await _delete(browser, a.id)

    assert_error(await check_link(audit_client, raw), 400, "ACCOUNT_LINK_UNUSABLE")
    stored = await reload_user(audit_db, a.id)
    assert (await link_by_value(audit_db, late)).invalidated_at == stored.anonymized_at


async def test_a_deletion_releases_the_google_account(
    google_audit_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[06-01-S89] B is unlinked; signing in with that Google account is refused."""
    browser, _ = await admin(google_audit_client, audit_db)
    b = await add_user(
        audit_db, email="ann@example.com", is_active=False, google_subject="google-sub-1"
    )

    await _delete(browser, b.id)
    google.subject, google.email = "google-sub-1", "ann@example.com"
    device = Browser(google_audit_client)
    started = await device.request("GET", "/api/v1/google-authorization")
    query = google.remember(started.json()["data"]["authorizationUrl"])
    response = await device.request(
        "POST", "/api/v1/google-sessions", json={"code": "4/test-code", "state": query["state"]}
    )

    assert (await reload_user(audit_db, b.id)).google_subject is None
    assert_error(response, 401, "ACCOUNT_GOOGLE_REJECTED")
