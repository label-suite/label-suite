"""Every self-service write to an account locks the account first (issue #1017, both tiers).

Each test drives one path through the real routes and records the statements the action
runs (``tests.support.write_order``). The first statement that writes an account table
must be the account write gate's lock of the account's ``users`` row: no session, link,
pending change or account column is written before it. Requesting a reset link may
write its Email-keyed request record first, which belongs to no account. Completing a
registration inserts the new account first and then locks it before starting the
session. Signing out ends one session without entering the gate, so it locks nothing.
The administrators' paths and the daily avatar jobs are in
``test_account_write_gate_order_admin.py``.
"""

from datetime import timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from tests.factories.accounts import PLAIN, add_password_link, add_user
from tests.support.browser import Browser
from tests.support.email_change import add_pending, rewind, submit, verify
from tests.support.email_change import resend as resend_change
from tests.support.google_link import (
    NEW_SUB,
    change,
    finish_change,
    finish_link,
    google_sign_in,
    link,
    linked,
)
from tests.support.google_oidc import FakeGoogle
from tests.support.mail import PublishSpy
from tests.support.password_reset import redeem_link
from tests.support.profile import signed_in
from tests.support.registration import VERIFICATIONS_PATH, submitted_token
from tests.support.resend import FakeResend
from tests.support.write_order import (
    assert_locked_first,
    is_lock_of,
    recorded_writes,
)

pytestmark = pytest.mark.integration

REPLACEMENT = "Another-Horse-8"


async def test_signing_in_with_a_password_locks_the_account_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    with recorded_writes() as writes:
        assert (await Browser(client).sign_in()).status_code == 201
    assert_locked_first(writes, user.id)


async def test_signing_in_with_a_linked_google_account_locks_the_account_first(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    user = await add_user(audit_db, google_subject=google.subject)
    with recorded_writes() as writes:
        assert (await google_sign_in(Browser(google_client), google)).status_code == 201
    assert_locked_first(writes, user.id)


async def test_linking_on_a_google_sign_in_locks_the_account_first(
    google_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    user = await add_user(audit_db, email=google.email)
    with recorded_writes() as writes:
        assert (await google_sign_in(Browser(google_client), google)).status_code == 201
    assert_locked_first(writes, user.id)


async def test_refreshing_a_session_locks_the_account_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    with recorded_writes() as writes:
        assert (await browser.refresh()).status_code == 201
    assert_locked_first(writes, user.id)


async def test_signing_out_locks_no_account(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    with recorded_writes() as writes:
        assert (await browser.sign_out()).status_code == 204
    assert writes, "signing out wrote nothing"
    assert not [write for write in writes if write.table == "users"]
    assert not [write for write in writes if is_lock_of(write, user.id)]


async def test_saving_the_profile_locks_the_account_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    body = {"name": "李大華", "contactInfo": "ext. 12"}
    with recorded_writes() as writes:
        response = await browser.request("PATCH", "/api/v1/current-profile", json=body, csrf=True)
    assert response.status_code == 200, response.text
    assert_locked_first(writes, user.id)


async def test_changing_the_password_locks_the_account_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    body = {"currentPassword": PLAIN, "newPassword": REPLACEMENT}
    with recorded_writes() as writes:
        response = await browser.request("PUT", "/api/v1/current-password", json=body, csrf=True)
    assert response.status_code == 204, response.text
    assert_locked_first(writes, user.id)


async def test_submitting_a_new_email_locks_the_account_first(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    browser, user = await signed_in(mail_client, audit_db)
    with recorded_writes() as writes:
        response = await submit(browser, "new@example.com")
    assert response.status_code == 201, response.text
    assert_locked_first(writes, user.id)


async def test_linking_a_google_account_locks_the_account_first(
    google_mail_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    browser, user = await signed_in(google_mail_client, audit_db)
    _, state = await link(browser, google)
    with recorded_writes() as writes:
        response = await finish_link(browser, state)
    assert response.status_code == 204, response.text
    assert_locked_first(writes, user.id)


async def test_changing_the_google_account_locks_the_account_first(
    google_mail_client: httpx.AsyncClient, audit_db: AsyncSession, google: FakeGoogle
) -> None:
    browser, user = await linked(google_mail_client, audit_db)
    _, state = await change(browser, google)
    google.subject, google.email = NEW_SUB, "new.name@gmail.com"
    with recorded_writes() as writes:
        response = await finish_change(browser, state)
    assert response.status_code == 204, response.text
    assert_locked_first(writes, user.id)


async def test_requesting_a_reset_link_locks_the_account_after_its_request_record(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    user = await add_user(audit_db)
    with recorded_writes() as writes:
        response = await mail_client.post(
            "/api/v1/password-reset-requests", json={"email": user.email}
        )
    assert response.status_code == 202, response.text
    assert_locked_first(writes, user.id)


async def test_completing_a_registration_locks_the_new_account_before_its_session(
    registration_client: httpx.AsyncClient, account_db: AsyncSession, publish: PublishSpy
) -> None:
    token = await submitted_token(registration_client, publish)
    with recorded_writes() as writes:
        response = await registration_client.post(VERIFICATIONS_PATH, json={"token": token})
    assert response.status_code == 201, response.text
    user_id = (await account_db.execute(select(User.id))).scalar_one()
    verbs = [(write.verb, write.table) for write in writes]
    inserted = verbs.index(("INSERT INTO", "users"))
    started = verbs.index(("INSERT INTO", "account_session"))
    locks = [i for i, write in enumerate(writes) if is_lock_of(write, user_id)]
    assert locks and inserted < locks[0] < started, [write.statement for write in writes]


async def test_saving_notification_preferences_locks_the_account_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    browser, user = await signed_in(client, account_db)
    keys = (
        "annotation_completed",
        "review_completed",
        "trial_completed",
        "formal_annotation_completed",
        "annotation_list_assigned",
        "review_list_assigned",
    )
    events = [{"eventKey": key, "inAppEnabled": False, "emailEnabled": True} for key in keys]
    with recorded_writes() as writes:
        response = await browser.request(
            "PUT", "/api/v1/notification-preferences", json={"events": events}, csrf=True
        )
    assert response.status_code == 200, response.text
    assert_locked_first(writes, user.id)


async def test_resending_the_email_change_mail_locks_the_account_first(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    browser, user = await signed_in(mail_client, audit_db)
    assert (await submit(browser, "new@example.com")).status_code == 201
    await rewind(audit_db, user.id, timedelta(seconds=61))
    with recorded_writes() as writes:
        response = await resend_change(browser)
    assert response.status_code == 201, response.text
    assert_locked_first(writes, user.id)


async def test_setting_a_password_with_a_link_locks_the_account_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    raw = await add_password_link(account_db, user)
    with recorded_writes() as writes:
        response = await redeem_link(client, raw)
    assert response.status_code == 200, response.text
    assert_locked_first(writes, user.id)


async def test_using_an_email_change_link_locks_the_account_first(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    token = await add_pending(account_db, user.id, "new@example.com")
    with recorded_writes() as writes:
        response = await verify(client, token)
    assert response.status_code == 204, response.text
    assert_locked_first(writes, user.id)
