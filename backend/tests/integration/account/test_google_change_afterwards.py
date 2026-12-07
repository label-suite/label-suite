"""Signing in with Google after the linked Google account was changed (``account-login``).

Nothing new in the sign-in: the old Google account's ``sub`` no longer belongs to any
account, so the usual rules decide (system-design D10). An account with the same Email
that is already linked refuses it; another account with that Email and no Google link
is linked automatically and signed in, and the account that changed keeps its new link.
A change flow never signs anyone in, and a sign-in ``state`` never looks like one.
"""

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cookies import OIDC_FLOW_COOKIE
from tests.factories.accounts import PLAIN, add_user, reload_user, sessions_of
from tests.support.browser import SESSION_COOKIES, Browser, cleared, set_cookies
from tests.support.google_link import (
    NEW_SUB,
    OLD_SUB,
    change,
    changed,
    google_records,
    google_sign_in,
    linked,
)
from tests.support.google_oidc import FakeGoogle
from tests.support.profile import assert_error

pytestmark = pytest.mark.integration

A_EMAIL = "a@example.com"
B_EMAIL = "b@example.com"


async def test_01_04_s145_the_old_google_account_no_longer_signs_in(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S145] Same verified Email, no other unlinked account: refused, still 乙."""
    browser, user = await linked(google_client, audit_db, email=A_EMAIL)
    assert (await changed(browser, google)).status_code == 204
    google.subject, google.email, google.email_verified = OLD_SUB, A_EMAIL, True

    response = await google_sign_in(Browser(google_client), google)

    assert_error(response, 401, "ACCOUNT_GOOGLE_REJECTED")
    assert (await reload_user(audit_db, user.id)).google_subject == NEW_SUB


async def test_01_04_s170_01_01_s56_the_old_google_account_links_another_unlinked_account(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S170][01-01-S56] 甲 now links B; A keeps 乙, its password and its sessions."""
    browser, a = await linked(google_client, audit_db, email=A_EMAIL)
    b = await add_user(audit_db, email=B_EMAIL)
    assert (await changed(browser, google)).status_code == 204
    signed_again = Browser(google_client)
    assert (await signed_again.sign_in(A_EMAIL, PLAIN)).status_code == 201
    a_before = await reload_user(audit_db, a.id)
    held = (a_before.google_subject, a_before.hashed_password, a_before.credential_version)
    sessions_before = [(s.id, s.revoked_at) for s in await sessions_of(audit_db, a.id)]
    google.subject, google.email, google.email_verified = OLD_SUB, B_EMAIL, True

    response = await google_sign_in(Browser(google_client), google)

    assert response.status_code == 201
    assert response.json()["data"]["user"]["id"] == str(b.id)
    assert [r.action for r in await google_records(audit_db, b.id)] == ["user.google_linked"]
    a_after = await reload_user(audit_db, a.id)
    assert (a_after.google_subject, a_after.hashed_password, a_after.credential_version) == held
    assert [(s.id, s.revoked_at) for s in await sessions_of(audit_db, a.id)] == sessions_before
    assert (await signed_again.me()).status_code == 200
    again_with_old = await google_sign_in(Browser(google_client), google)
    assert again_with_old.json()["data"]["user"]["id"] == str(b.id)
    google.subject = NEW_SUB
    with_new = await google_sign_in(Browser(google_client), google)
    assert with_new.json()["data"]["user"]["id"] == str(a.id)


async def test_a_change_flow_cannot_sign_in(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec「更換用途的流程不能拿來登入」: 400, the flow cookie cleared, nothing changed."""
    browser, user = await linked(google_client, audit_db)
    _, state = await change(browser, google)
    google.subject = NEW_SUB
    caller = Browser(google_client)
    caller.cookies[OIDC_FLOW_COOKIE] = browser.cookies[OIDC_FLOW_COOKIE]

    response = await caller.request(
        "POST", "/api/v1/google-sessions", json={"code": "4/c", "state": state}
    )

    assert_error(response, 400, "ACCOUNT_GOOGLE_FLOW_INVALID")
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert not set(SESSION_COOKIES) & set(set_cookies(response))
    assert google.exchanges == []
    assert (await reload_user(audit_db, user.id)).google_subject == OLD_SUB


async def test_a_sign_in_state_never_carries_the_change_prefix(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec「登入流程的 state 不帶更換前綴」."""
    response = await google_client.get("/api/v1/google-authorization")

    query = google.remember(response.json()["data"]["authorizationUrl"])
    assert not query["state"].startswith("change.")
