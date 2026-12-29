"""What the order of the member list must not tell (spec task-members "排序看不出邀請的 Email
有沒有帳號" and "已刪除的成員順序不透露原本是誰"; spec 03-03 Q116; member-list-sorting D2).

An invitation has the place of the Email its row shows, whether or not that Email has an account
and whatever its name is. A deleted member has the place of what is still seen: neither the old
name and Email nor what is stored in their place may show in the order.
"""

import re
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from tests.factories.accounts import add_user
from tests.integration.conftest import reset_audit_schema
from tests.support.browser import Browser
from tests.support.profile import set_user
from tests.support.task_list import user_id_of
from tests.support.task_members import MEMBER_SORTS, add_invitation, add_member, overview_path
from tests.support.task_settings import create_task
from tests.support.users import admin, user_path

pytestmark = pytest.mark.integration

JOINED = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
INVITED = "amy@example.com"
RANDOM = re.compile(r'"(traceId|timestamp)":"[^"]*"')


async def _every_order(leader: Browser, task_id: uuid.UUID) -> dict[str, str]:
    """Return the whole body of every order, without the time and the trace number."""
    bodies = {}
    for sort in MEMBER_SORTS:
        response = await leader.request("GET", overview_path(task_id), params={"sort": sort})
        assert response.status_code == 200, response.text
        bodies[sort], found = RANDOM.subn("", response.text)
        assert found == 2
    return bodies


async def _shown(leader: Browser, task_id: uuid.UUID, sort: str) -> list[str]:
    """Return what the name column shows after the leader, in order."""
    response = await leader.request("GET", overview_path(task_id), params={"sort": sort})
    rows = response.json()["data"]["members"]["items"]
    return [row["name"] or row["email"] or row["deletedCode"] for row in rows[1:]]


@pytest.mark.parametrize("days", [0, 8], ids=["invited", "expired"])
async def test_no_order_tells_whether_an_invited_email_has_an_account(
    client: httpx.AsyncClient, account_db: AsyncSession, days: int
) -> None:
    """[03-03-S473] 排序看不出邀請的 Email 有沒有帳號, before and after it has expired.

    The account is called first what comes before every name of the list and then what comes after,
    so that an order by it would move the row in one of the two.
    """
    db = account_db
    leader, task_id = await create_task(client, db)
    await add_member(db, task_id, "Bob", plain=None)
    await add_member(db, task_id, "丁語彤", email="ting@example.com", plain=None)
    inviter = await user_id_of(db, "leader@example.com")
    ago = timedelta(days=days)
    await add_invitation(db, task_id, INVITED, "annotator", inviter, sent_ago=ago)

    without = await _every_order(leader, task_id)
    account = await add_user(db, email=INVITED, name="陳艾美", plain=None)
    with_account = await _every_order(leader, task_id)
    for name in ("00 陳艾美", "龘陳艾美"):
        await set_user(db, account.id, name=name)
        assert await _every_order(leader, task_id) == without

    assert with_account == without
    assert await _shown(leader, task_id, "name.asc") == [INVITED, "Bob", "丁語彤"]
    assert await _shown(leader, task_id, "name.desc") == ["丁語彤", "Bob", INVITED]
    for body in with_account.values():
        assert "陳艾美" not in body and str(account.id) not in body


CODES = ("7AAAAA", "2AAAAA")
OLD_NAMES = ("CANARY-ada", "CANARY-zoe")


async def _deleted_members(
    browser: Browser, db: AsyncSession, task_id: uuid.UUID, names: tuple[str, ...]
) -> dict[str, uuid.UUID]:
    """Add two members, delete their accounts for real, and return the accounts by code.

    They were called ``names``, in this order, and differ in nothing that is seen but the code.
    """
    accounts = {}
    for name, code in zip(names, CODES, strict=True):
        member = await add_member(db, task_id, name, created_at=JOINED, plain=None, is_active=False)
        gone = await browser.request("DELETE", user_path(member.user_id), csrf=True)
        assert gone.status_code == 204, gone.text
        await set_user(db, member.user_id, anonymized_code=code)
        accounts[code] = member.user_id
    return accounts


async def _codes(leader: Browser, task_id: uuid.UUID) -> dict[str, list[str]]:
    return {sort: await _shown(leader, task_id, sort) for sort in MEMBER_SORTS}


async def test_no_order_tells_who_a_deleted_member_was(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """Scenario: 已刪除的成員順序不透露原本是誰.

    The two groups are alike in all that is seen, on databases of their own; only the old names
    and Emails are the other way round. Then the stand-ins of one group are changed.
    """
    db, orders, texts = audit_db, [], []
    for names in (OLD_NAMES, OLD_NAMES[::-1]):
        await db.rollback()
        await reset_audit_schema(migrated_engine)
        browser, _ = await admin(audit_client, db)
        leader, task_id = await create_task(audit_client, db)
        accounts = await _deleted_members(browser, db, task_id, names)
        orders.append(await _codes(leader, task_id))
        texts += (await _every_order(leader, task_id)).values()

    for turn, codes in enumerate((sorted(accounts), sorted(accounts, reverse=True))):
        for place, code in enumerate(codes):
            stand_in = {"name": f"{place} stand-in", "email": f"{place}-{turn}@invalid"}
            await set_user(db, accounts[code], **stand_in)
        orders.append(await _codes(leader, task_id))
        texts += (await _every_order(leader, task_id)).values()

    assert orders == [dict.fromkeys(MEMBER_SORTS, sorted(CODES))] * 4
    for text in texts:
        for value in (*OLD_NAMES, "已刪除", "stand-in", "@invalid"):
            assert value.lower() not in text.lower()
