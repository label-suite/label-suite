"""Integration tests for a change of the linked Google account that does not happen.

Every refusal of finishing a change answers the same ``400 ACCOUNT_GOOGLE_CHANGE_FAILED``
and clears only the flow cookie; choosing the Google account already linked is the
``409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED``. Either way both accounts, every session, the
pending Email change and the audit log stay as they were, and no mail is queued
(spec ``google-account-link``「更換失敗一律同一個回應且什麼都不改」). The production app
with Google and mail configured; ``FakeGoogle`` answers at the network boundary only.
"""

import json
import secrets
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.cookies import OIDC_FLOW_COOKIE
from app.core.tokens import sign_payload, verify_payload
from app.modules.account.repository import LockedAccount
from app.modules.account.service import SessionService
from tests.factories.accounts import PLAIN, add_user, reload_user, sessions_of
from tests.support.browser import Browser, cleared
from tests.support.email_change import add_pending, pending_of
from tests.support.google_link import (
    CHANGES,
    KEYS,
    NEW_SUB,
    OLD_SUB,
    change,
    direct_change,
    finish_change,
    finish_link,
    google_records,
    google_sign_in,
    linked,
    principal_of,
    start_change,
)
from tests.support.google_oidc import FakeGoogle
from tests.support.mail import PublishSpy
from tests.support.profile import assert_error, set_user, turn_off
from tests.support.users import refused_audit_writes

pytestmark = pytest.mark.integration

EMAIL = "user@example.com"
FAILED = "Your Google account was not changed. Please try again."
T0 = datetime(2026, 12, 7, 6, 32, 41, tzinfo=UTC)


def flow_payload(browser: Browser) -> dict[str, Any]:
    """Return the signed payload of ``browser``'s flow cookie."""
    raw = verify_payload(KEYS.oidc_flow, browser.cookies[OIDC_FLOW_COOKIE])
    assert raw is not None
    data: dict[str, Any] = json.loads(raw)
    return data


def resign(browser: Browser, **fields: Any) -> str:
    """Re-sign ``browser``'s flow cookie with ``fields`` replaced; return the new ``state``."""
    payload = flow_payload(browser) | fields
    browser.cookies[OIDC_FLOW_COOKIE] = sign_payload(KEYS.oidc_flow, json.dumps(payload))
    state: str = payload["state"]
    return state


async def _assert_unchanged(db: AsyncSession, user_id: Any, *devices: Browser) -> None:
    stored = await reload_user(db, user_id)
    assert (stored.google_subject, stored.credential_version) == (OLD_SUB, 0)
    assert stored.hashed_password is not None
    for device in devices:
        assert (await device.me()).status_code == 200
    assert await google_records(db) == []


async def test_01_04_s154_choosing_the_linked_account_changes_nothing(
    google_mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    publish: PublishSpy,
) -> None:
    """[01-04-S154] 409; only the flow cookie cleared; A and B stay in; nothing recorded."""
    device_a, user = await linked(google_mail_client, audit_db)
    device_b = Browser(google_mail_client)
    assert (await device_b.sign_in(EMAIL, PLAIN)).status_code == 201
    _, state = await change(device_a, google)
    google.subject = OLD_SUB

    response = await finish_change(device_a, state)

    body = assert_error(response, 409, "ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED")
    assert body["data"] is None
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    await _assert_unchanged(audit_db, user.id, device_a, device_b)
    assert publish.calls == []


async def test_01_04_s157_google_refusing_is_the_one_400(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S157] A code that yields no identity: 400, only the flow cookie cleared."""
    browser, user = await linked(google_client, audit_db)
    _, state = await change(browser, google)
    google.fail_exchange = True

    response = await finish_change(browser, state)

    body = assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    assert body["message"] == FAILED
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    await _assert_unchanged(audit_db, user.id, browser)


async def test_01_04_s158_a_google_account_linked_elsewhere_reveals_nobody(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S158] G2 belongs to 乙: 400 without 乙's name, Email or id; nobody changes."""
    device_a, user = await linked(google_client, audit_db)
    device_b = Browser(google_client)
    assert (await device_b.sign_in(EMAIL, PLAIN)).status_code == 201
    other = await add_user(
        audit_db, email="other@example.com", name="另一位", google_subject=NEW_SUB
    )
    other_device = Browser(google_client)
    assert (await other_device.sign_in("other@example.com", PLAIN)).status_code == 201
    _, state = await change(device_a, google)
    google.subject = NEW_SUB

    response = await finish_change(device_a, state)

    assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    for leaked in ("other@example.com", "另一位", str(other.id), NEW_SUB):
        assert leaked not in response.text
    await _assert_unchanged(audit_db, user.id, device_a, device_b, other_device)
    assert (await reload_user(audit_db, other.id)).google_subject == NEW_SUB


async def test_a_refused_change_keeps_every_session_and_both_sign_ins(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec: a 400 leaves the sign-in cookies; the old Google account and password work."""
    device_a, user = await linked(google_client, audit_db)
    device_b = Browser(google_client)
    assert (await device_b.sign_in(EMAIL, PLAIN)).status_code == 201
    _, state = await change(device_a, google)
    google.fail_exchange = True

    response = await finish_change(device_a, state)

    assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    await _assert_unchanged(audit_db, user.id, device_a, device_b)
    google.fail_exchange, google.subject = False, OLD_SUB
    assert (await google_sign_in(Browser(google_client), google)).status_code == 201
    assert (await Browser(google_client).sign_in(EMAIL, PLAIN)).status_code == 201


async def _tampered(
    case: str, client: httpx.AsyncClient, google: FakeGoogle, a: Browser, state: str
) -> str:
    """Replace ``a``'s flow cookie or ``state`` as ``case`` says; return the ``state`` to send."""
    if case == "no cookie":
        a.cookies.pop(OIDC_FLOW_COOKIE)
    elif case == "forged cookie":
        a.cookies[OIDC_FLOW_COOKIE] = a.cookies[OIDC_FLOW_COOKIE][:-2] + "xx"
    elif case == "expired cookie":
        state = resign(a, exp=flow_payload(a)["exp"] - 601)
    elif case == "sign-in cookie":
        started = await a.request("GET", "/api/v1/google-authorization")
        state = google.remember(started.json()["data"]["authorizationUrl"])["state"]
    elif case == "link cookie":
        state = resign(a, intent="link", state="link." + secrets.token_urlsafe(32))
    elif case == "other state":
        state = "change." + secrets.token_urlsafe(32)
    elif case == "other session":
        other = Browser(client)
        assert (await other.sign_in(EMAIL, PLAIN)).status_code == 201
        _, state = await change(other, google)
        a.cookies[OIDC_FLOW_COOKIE] = other.cookies[OIDC_FLOW_COOKIE]
    return state


async def _failure(
    case: str, client: httpx.AsyncClient, db: AsyncSession, google: FakeGoogle, a: Browser
) -> httpx.Response:
    """Prepare ``case`` on device ``a``, finish the change and return the response."""
    _, state = await change(a, google)
    google.subject = NEW_SUB
    if case == "google refuses":
        google.fail_exchange = True
    elif case == "linked elsewhere":
        await add_user(db, email="other@example.com", name="另一位", google_subject=NEW_SUB)
    elif case == "no password any more":
        await set_user(db, uuid.UUID(flow_payload(a)["userId"]), hashed_password=None)
    else:
        state = await _tampered(case, client, google, a, state)
    return await finish_change(a, state)


FAILURES = [
    ("no cookie", False),
    ("forged cookie", False),
    ("expired cookie", False),
    ("sign-in cookie", False),
    ("link cookie", False),
    ("other state", False),
    ("other session", False),
    ("google refuses", True),
    ("linked elsewhere", True),
    ("no password any more", True),
]


@pytest.mark.parametrize(("case", "reaches_google"), FAILURES, ids=[c for c, _ in FAILURES])
async def test_every_failed_change_answers_alike_and_changes_nothing(
    google_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    case: str,
    reaches_google: bool,
) -> None:
    """Spec「各種更換失敗的回應相同」: ten causes, one body, only the flow cookie cleared."""
    device, user = await linked(google_client, audit_db)
    hashed = user.hashed_password

    response = await _failure(case, google_client, audit_db, google, device)

    body = assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    assert (body["message"], body["data"], body["errors"]) == (FAILED, None, None)
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert bool(google.exchanges) is reaches_google
    stored = await reload_user(audit_db, user.id)
    assert (stored.google_subject, stored.credential_version) == (OLD_SUB, 0)
    if case != "no password any more":
        assert stored.hashed_password == hashed
    assert await google_records(audit_db) == []


async def test_01_04_s166_no_failed_link_or_change_writes_a_record(
    google_mail_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """[01-04-S166] Seven failures later the two actions' counts are what they were."""
    device, _ = await linked(google_mail_client, audit_db)
    before = len(await google_records(audit_db))
    # Cancelled at Google: the callback page sends nothing, so no request is made here.
    wrong = await start_change(device, {"currentPassword": "Wrong-Horse-7"})
    assert_error(wrong, 400, "ACCOUNT_CURRENT_PASSWORD_INVALID")
    for _ in range(9):
        await start_change(device, {"currentPassword": "Wrong-Horse-7"})
    assert_error(await start_change(device), 429, "ACCOUNT_REAUTH_LIMITED")
    fresh = Browser(google_mail_client)
    assert (await fresh.sign_in(EMAIL, PLAIN)).status_code == 201
    outcomes = []
    for setup in ("google refuses", "linked elsewhere", "same account"):
        _, state = await change(fresh, google)
        google.fail_exchange = setup == "google refuses"
        google.subject = OLD_SUB if setup == "same account" else NEW_SUB
        if setup == "linked elsewhere":
            await add_user(audit_db, email="other@example.com", google_subject=NEW_SUB)
        outcomes.append((await finish_change(fresh, state)).status_code)
    unlinked = Browser(google_mail_client)
    await add_user(audit_db, email="third@example.com")
    assert (await unlinked.sign_in("third@example.com", PLAIN)).status_code == 201
    google.fail_exchange = True
    started = await unlinked.request(
        "POST", "/api/v1/google-link-authorizations", json={"currentPassword": PLAIN}, csrf=True
    )
    link_state = google.remember(started.json()["data"]["authorizationUrl"])["state"]
    outcomes.append((await finish_link(unlinked, link_state)).status_code)

    assert outcomes == [400, 400, 409, 400]
    assert len(await google_records(audit_db)) == before


# --- access, field checks and flow intents -----------------------------------------------


async def test_finishing_needs_a_session_csrf_and_valid_fields(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec: 401 without cookies, 403 without CSRF, 422 for bad fields; no cookie cleared."""
    browser, user = await linked(google_client, audit_db)
    _, state = await change(browser, google)
    google.subject = NEW_SUB

    anonymous = await google_client.post(CHANGES, json={"code": "4/c", "state": state})
    no_csrf = await finish_change(browser, state, csrf=False)
    invalid = [
        await browser.request("POST", CHANGES, json=body, csrf=True)
        for body in (
            {"state": state},
            {"code": "4/c", "state": ""},
            {"code": "4/c", "state": "s" * 513},
            {"code": "4/c", "state": state, "userId": str(user.id)},
        )
    ]

    assert_error(anonymous, 401, "AUTH_REQUIRED")
    assert_error(no_csrf, 403, "CSRF_FAILED")
    for response in invalid:
        assert_error(response, 422, "VALIDATION_FAILED")
    for response in (anonymous, no_csrf, *invalid):
        assert cleared(response) == set()
    assert google.exchanges == []
    assert (await reload_user(audit_db, user.id)).google_subject == OLD_SUB


async def test_with_the_edit_cell_off_a_change_cannot_finish(
    google_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    matrix_db: AsyncEngine,
) -> None:
    """Spec「編輯權限被關掉時不能更換 Google 帳號」, the finishing half."""
    browser, user = await linked(google_client, audit_db)
    _, state = await change(browser, google)
    await turn_off(matrix_db, "user", "account.profile.edit")

    response = await finish_change(browser, state)

    assert_error(response, 403, "PERMISSION_DENIED")
    assert OIDC_FLOW_COOKIE not in cleared(response)
    assert google.exchanges == []
    assert (await reload_user(audit_db, user.id)).google_subject == OLD_SUB


async def test_a_change_flow_cannot_finish_a_link(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec: a change flow's cookie and ``state`` sent to the link endpoint are refused."""
    browser, user = await linked(google_client, audit_db)
    hashed = user.hashed_password
    _, state = await change(browser, google)

    response = await finish_link(browser, state)

    assert_error(response, 400, "ACCOUNT_GOOGLE_LINK_FAILED")
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert google.exchanges == []
    stored = await reload_user(audit_db, user.id)
    assert (stored.google_subject, stored.hashed_password) == (OLD_SUB, hashed)


async def test_a_link_flow_cannot_finish_a_change(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    """Spec: a link flow's cookie and ``link.`` state sent to the change endpoint are refused."""
    browser, _ = await linked(google_client, audit_db)
    await change(browser, google)
    state = resign(browser, intent="link", state="link." + secrets.token_urlsafe(32))

    response = await finish_change(browser, state)

    assert_error(response, 400, "ACCOUNT_GOOGLE_CHANGE_FAILED")
    assert cleared(response) == {OIDC_FLOW_COOKIE}
    assert google.exchanges == []


# --- all or nothing ----------------------------------------------------------------------


async def test_an_audit_record_that_cannot_be_written_undoes_the_change(
    google_mail_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    google: FakeGoogle,
    publish: PublishSpy,
) -> None:
    """Spec「稽核紀錄寫不進去時更換整件事不生效」: 500 and everything as before."""
    device_a, user = await linked(google_mail_client, audit_db)
    await add_pending(audit_db, user.id, "new@example.com")
    _, state = await change(device_a, google)
    google.subject = NEW_SUB

    async with refused_audit_writes(audit_db):
        response = await finish_change(device_a, state)

    assert_error(response, 500, "INTERNAL_ERROR")
    await _assert_unchanged(audit_db, user.id, device_a)
    assert await pending_of(audit_db, user.id) is not None
    assert publish.calls == []


class FailingSessions(SessionService):
    """A real ``SessionService`` whose ``revoke_all`` fails, a late step of the change."""

    async def revoke_all_by_user_id(self, user_id: uuid.UUID, now: datetime) -> int:
        raise RuntimeError("revoking failed")

    async def revoke_all(self, account: LockedAccount, now: datetime) -> int:
        raise RuntimeError("revoking failed")


async def test_a_failure_midway_puts_everything_back(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle, tmp_path: Path
) -> None:
    """Spec ``login-session``「更換 Google 帳號中途失敗就全部回到原狀」."""
    device_a, user = await linked(google_client, audit_db)
    user_id = user.id
    device_b = Browser(google_client)
    assert (await device_b.sign_in(EMAIL, PLAIN)).status_code == 201
    await add_pending(audit_db, user_id, "new@example.com")
    (session_id, *_) = [s.id for s in await sessions_of(audit_db, user_id)]
    google.subject = NEW_SUB

    with pytest.raises(RuntimeError):
        await direct_change(
            audit_db,
            tmp_path,
            google,
            principal_of(user_id, session_id),
            T0,
            sessions=FailingSessions,
        )

    await _assert_unchanged(audit_db, user_id, device_a, device_b)
    assert await pending_of(audit_db, user_id) is not None
    google.subject = OLD_SUB
    assert (await google_sign_in(Browser(google_client), google)).status_code == 201
    google.subject = NEW_SUB
    rejected = await google_sign_in(Browser(google_client), google)
    assert_error(rejected, 401, "ACCOUNT_GOOGLE_REJECTED")
