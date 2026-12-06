"""Integration tests for the audit side of a deletion (spec ``audit-log``, 06-01; task 3.3).

A deletion writes exactly one ``user.deleted`` record with no summary field and clears,
in the same transaction, the personal data of every record about the deleted account,
whatever its age; the rest of each record and every other account's records stay
byte for byte. A repeated or refused deletion writes nothing. Records are read back
through ``summary_view`` and as stored text.
"""

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from sqlalchemy import Text, cast, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditEvent, AuditRecorder, summary_view
from app.core.audit_retention import clear_personal_data
from app.modules.account.models import User
from tests.factories.accounts import add_user
from tests.support.browser import Browser
from tests.support.profile import assert_error
from tests.support.users import USERS_PATH, admin, audit_rows, user_path

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 4, 1, 0, tzinfo=UTC)
KEPT = ("occurred_at", "action", "actor_user_id", "actor_role", "target_type", "target_id")
ORIGINALS = ("Ann Lin", "Ann L.", "ann@example.com")


async def _record(
    db: AsyncSession,
    actor: User,
    target: User,
    action: str,
    before: dict[str, Any],
    after: dict[str, Any],
    at: datetime = T0,
) -> int:
    entry = AuditEntry(
        action=action,
        target_type="user",
        target_id=str(target.id),
        actor=AuditActor.user(actor.id, "super_admin"),
        before=before,
        after=after,
    )
    event = AuditRecorder(clock=lambda: at).record(db, entry)
    assert event is not None
    await db.commit()
    return event.id


def _columns() -> list[Any]:
    """The seven kept columns, ``payload_summary`` as its stored text."""
    return [AuditEvent.__table__.c[name] for name in KEPT] + [
        cast(AuditEvent.payload_summary, Text)
    ]


async def _stored(db: AsyncSession, event_id: int) -> tuple[Any, ...]:
    query = select(*_columns()).where(AuditEvent.id == event_id)
    return tuple((await db.execute(query)).one())


async def _whole(db: AsyncSession, event_id: int) -> tuple[Any, ...]:
    """Every column, ``pii_values`` as its stored text too."""
    query = select(*_columns(), cast(AuditEvent.pii_values, Text)).where(AuditEvent.id == event_id)
    return tuple((await db.execute(query)).one())


async def _event(db: AsyncSession, event_id: int) -> AuditEvent:
    query = select(AuditEvent).where(AuditEvent.id == event_id)
    return (await db.execute(query.execution_options(populate_existing=True))).scalar_one()


async def _count(db: AsyncSession) -> int:
    return int((await db.execute(select(func.count()).select_from(AuditEvent))).scalar_one())


async def _delete(browser: Browser, user_id: object) -> httpx.Response:
    return await browser.request("DELETE", user_path(user_id), csrf=True)


async def test_a_deletion_clears_the_accounts_audit_personal_data(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-02-S73] B's two records lose their personal data; nothing else changes."""
    browser, a = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="ann@example.com", name="Ann L.", is_active=False)
    c = await add_user(audit_db, email="cee@example.com", name="Cee")
    created = await _record(
        audit_db, a, b, "user.created", {}, {"name": "Ann Lin", "email": "ann@example.com"}
    )
    renamed = await _record(
        audit_db, a, b, "user.updated", {"name": "Ann Lin"}, {"name": "Ann L."}, T0 + timedelta(1)
    )
    theirs = await _record(
        audit_db, a, c, "user.created", {}, {"name": "Cee", "email": "cee@example.com"}
    )
    before = {i: await _stored(audit_db, i) for i in (created, renamed)}
    c_before, count = await _whole(audit_db, theirs), await _count(audit_db)

    assert (await _delete(browser, b.id)).status_code == 204

    for event_id in (created, renamed):
        event = await _event(audit_db, event_id)
        assert event.pii_values is None
        changes = summary_view(event).changes
        slots = [changes[name].after for name in ("name", "email") if name in changes]
        assert slots and all(slot.value is None and slot.removed for slot in slots)
        assert await _stored(audit_db, event_id) == before[event_id]
        whole = str(await _whole(audit_db, event_id))
        assert not any(text in whole for text in ORIGINALS)
    assert summary_view(await _event(audit_db, renamed)).changes["name"].before.removed
    assert await _whole(audit_db, theirs) == c_before
    assert await _count(audit_db) == count + 1


async def test_a_record_cleared_by_the_daily_purge_is_left_as_it_is(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, a = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="ann@example.com", is_active=False)
    old = await _record(
        audit_db,
        a,
        b,
        "user.created",
        {},
        {"name": "Ann Lin", "email": "ann@example.com"},
        T0 - timedelta(days=400),
    )
    await audit_db.execute(clear_personal_data([old]))
    await audit_db.commit()
    before = await _whole(audit_db, old)

    assert (await _delete(browser, b.id)).status_code == 204

    assert await _whole(audit_db, old) == before
    changes = summary_view(await _event(audit_db, old)).changes
    assert changes["name"].after.removed and changes["email"].after.removed


async def test_a_deletion_writes_one_record_with_no_summary_field(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "刪除寫下一筆沒有摘要欄位的紀錄"."""
    browser, a = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="ann@example.com", is_active=False)

    assert (await _delete(browser, b.id)).status_code == 204

    (event,) = await audit_rows(audit_db, b.id)
    assert (event.action, event.target_type, event.target_id, event.actor_user_id) == (
        "user.deleted",
        "user",
        str(b.id),
        a.id,
    )
    assert event.pii_values is None
    view = summary_view(event)
    assert (view.changes, view.details) == ({}, {})


async def test_a_repeated_or_refused_deletion_writes_nothing(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "重複與被擋下的刪除不寫紀錄"."""
    browser, _ = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="ann@example.com", is_active=False)
    c = await add_user(audit_db, email="cee@example.com")
    assert (await _delete(browser, b.id)).status_code == 204
    count = await _count(audit_db)

    again = await _delete(browser, b.id)
    refused = await _delete(browser, c.id)

    assert (again.status_code, again.content) == (204, b"")
    assert_error(refused, 409, "ACCOUNT_USER_NOT_DEACTIVATED")
    assert await _count(audit_db) == count
    assert [e.action for e in await audit_rows(audit_db, b.id)] == ["user.deleted"]
    assert await audit_rows(audit_db, c.id) == []


async def test_the_deleted_accounts_history_shows_cleared_values_and_the_deletion(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S74] The top record is ``deleted``; ``created`` shows its values removed."""
    browser, ben = await admin(audit_client, audit_db, name="Ben Chen")
    body = {"name": "Ann Lin", "email": "ann@example.com", "role": "user"}
    created = await browser.request("POST", USERS_PATH, json=body, csrf=True)
    assert created.status_code == 201, created.text
    b_id = created.json()["data"]["user"]["id"]
    deactivated = await browser.request(
        "PUT", user_path(b_id, "/account-status"), json={"status": "inactive"}, csrf=True
    )
    assert deactivated.status_code == 200, deactivated.text
    assert (await _delete(browser, b_id)).status_code == 204

    response = await browser.request("GET", user_path(b_id, "/account-changes"))

    assert response.status_code == 200, response.text
    items = response.json()["data"]["items"]
    assert [item["action"] for item in items] == ["deleted", "deactivated", "created"]
    top = items[0]
    assert top["changes"] == []
    assert top["actor"] == {"id": str(ben.id), "name": "Ben Chen", "deletedCode": None}
    fields = {change["field"]: change for change in items[-1]["changes"]}
    for name in ("name", "email"):
        assert (fields[name]["after"], fields[name]["afterRemoved"]) == (None, True)
    assert (fields["role"]["after"], fields["role"]["afterRemoved"]) == ("user", False)
    assert (fields["status"]["after"], fields["status"]["afterRemoved"]) == ("active", False)
    for text in ("Ann Lin", "ann@example.com"):
        assert text not in response.text
