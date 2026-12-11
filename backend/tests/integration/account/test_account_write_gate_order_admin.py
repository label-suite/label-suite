"""Administrators' writes and the daily avatar jobs lock the account first (issue #1017).

Split from ``test_account_write_gate_order.py`` by topic (B11); the rule and the
recorder are the same (``tests.support.write_order``). Editing an account into a
platform member (a demotion included) and changing an account's status lock the set
of active system administrators right before the target. Adding an account inserts it
first and then locks it before its setup link. The daily reclaim and the orphan sweep
lock through the sync gate. Both tiers.
"""

from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.account.models import User
from tests.factories.accounts import add_password_link, add_user
from tests.support.avatar_sweeps import SweepHarness
from tests.support.resend import FakeResend
from tests.support.users import USERS_PATH, admin, user_path
from tests.support.write_order import assert_locked_first, is_lock_of, recorded_writes

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 3, 18, 0, tzinfo=UTC)


async def test_adding_an_account_locks_it_before_its_setup_link(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    body = {"name": "Ann Lin", "email": "ann@example.com", "role": "user"}
    with recorded_writes() as writes:
        response = await browser.request("POST", USERS_PATH, json=body, csrf=True)
    assert response.status_code == 201, response.text
    new_id = (
        await audit_db.execute(select(User.id).where(User.email == "ann@example.com"))
    ).scalar_one()
    verbs = [(write.verb, write.table) for write in writes]
    inserted = verbs.index(("INSERT INTO", "users"))
    linked = verbs.index(("INSERT INTO", "account_password_token"))
    locks = [i for i, write in enumerate(writes) if is_lock_of(write, new_id)]
    assert locks and inserted < locks[0] < linked, [write.statement for write in writes]


async def test_resending_a_setup_mail_locks_the_account_first(
    mail_client: httpx.AsyncClient, audit_db: AsyncSession, resend: FakeResend
) -> None:
    browser, _ = await admin(mail_client, audit_db)
    ann = await add_user(audit_db, email="ann@example.com", plain=None)
    await add_password_link(audit_db, ann, purpose="invite")
    with recorded_writes() as writes:
        response = await browser.request(
            "POST", user_path(ann.id, "/password-setup-mails"), json={}, csrf=True
        )
    assert response.status_code == 201, response.text
    assert_locked_first(writes, ann.id)


async def test_promoting_an_account_locks_only_the_account_first(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    ann = await add_user(audit_db, email="ann@example.com")
    body = {"name": "Ann Lin", "email": "ann@example.com", "role": "super_admin"}
    with recorded_writes() as writes:
        response = await browser.request("PUT", user_path(ann.id), json=body, csrf=True)
    assert response.status_code == 200, response.text
    assert_locked_first(writes, ann.id)


async def test_demoting_an_administrator_locks_the_administrators_then_the_target(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    bee = await add_user(audit_db, email="bee@example.com", role="super_admin")
    body = {"name": bee.name, "email": "bee@example.com", "role": "user"}
    with recorded_writes() as writes:
        response = await browser.request("PUT", user_path(bee.id), json=body, csrf=True)
    assert response.status_code == 200, response.text
    assert_locked_first(writes, bee.id, admins_first=True)


@pytest.mark.parametrize(("active", "status"), [(True, "inactive"), (False, "active")])
async def test_changing_a_status_locks_the_administrators_then_the_target(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, active: bool, status: str
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    ann = await add_user(audit_db, email="ann@example.com", is_active=active)
    with recorded_writes() as writes:
        response = await browser.request(
            "PUT", user_path(ann.id, "/account-status"), json={"status": status}, csrf=True
        )
    assert response.status_code == 200, response.text
    assert_locked_first(writes, ann.id, admins_first=True)


async def test_deleting_an_account_locks_it_first(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    ann = await add_user(audit_db, email="ann@example.com", is_active=False)
    with recorded_writes() as writes:
        response = await browser.request("DELETE", user_path(ann.id), csrf=True)
    assert response.status_code == 204, response.text
    assert_locked_first(writes, ann.id)


async def test_the_orphan_sweep_and_the_daily_reclaim_lock_the_owner_first(
    sweeps: SweepHarness, account_db: AsyncSession
) -> None:
    user = await add_user(account_db)
    sweeps.save(user.id)
    with recorded_writes() as swept:
        sweeps.sweep(clock=lambda: NOW)
    assert_locked_first(swept, user.id)

    with recorded_writes() as reclaimed:
        outcome, _ = sweeps.daily(NOW + timedelta(days=1))
    assert outcome.deleted == 1
    assert_locked_first(reclaimed, user.id)
