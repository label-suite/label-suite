"""Integration tests for change records whose actor was deleted (spec 06-01, task 3.1).

The actor of a change is shown by its current name while the account exists, and by its
deletion code once deleted, never by the stored stand-in name; the code is the same one
``listUsers?status=deleted`` shows. Clearing a record's personal data never touches the
actor. The deactivation is made through the production app; the actor's deletion is
set up directly (the deletion itself is covered from task 3.3 on).
"""

from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.core.audit_retention import clear_personal_data
from tests.factories.accounts import add_user
from tests.support.profile import set_user
from tests.support.users import USERS_PATH, admin, user_path

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 4, 1, 0, tzinfo=UTC)


async def test_a_deleted_actor_shows_the_same_code_as_the_deleted_list(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S76] The actor is ``{id, name: null, deletedCode}``, as listed."""
    reader, _ = await admin(audit_client, audit_db, email="reader@example.com", name="Root")
    a_device, a = await admin(audit_client, audit_db, email="a@example.com", name="Amy Wu")
    c = await add_user(audit_db, email="cee@example.com", name="Cee")
    deactivated = await a_device.request(
        "PUT", user_path(c.id, "/account-status"), json={"status": "inactive"}, csrf=True
    )
    assert deactivated.status_code == 200, deactivated.text
    await set_user(
        audit_db,
        a.id,
        name="已刪除的使用者",
        email=f"deleted-{a.id}@invalid",
        is_active=False,
        anonymized_at=T0,
        anonymized_code="R4TW9P",
    )

    response = await reader.request("GET", user_path(c.id, "/account-changes"))
    listed = await reader.request("GET", USERS_PATH, params={"status": "deleted"})

    assert response.status_code == 200, response.text
    item = response.json()["data"]["items"][0]
    assert item["action"] == "deactivated"
    assert item["actor"] == {"id": str(a.id), "name": None, "deletedCode": "R4TW9P"}
    codes = {row["id"]: row["deletedCode"] for row in listed.json()["data"]["items"]}
    assert codes[str(a.id)] == item["actor"]["deletedCode"]
    for text in ("Amy Wu", "a@example.com", "已刪除的使用者", "@invalid"):
        assert text not in response.text


async def test_a_cleared_record_still_names_its_living_actor(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "操作者名稱不受清除影響": the actor keeps its current name and no code."""
    browser, ben = await admin(audit_client, audit_db, name="Ben Chen")
    target = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    entry = AuditEntry(
        action="user.updated",
        target_type="user",
        target_id=str(target.id),
        actor=AuditActor.user(ben.id, "super_admin"),
        before={"name": "Ann"},
        after={"name": "Ann Lin"},
    )
    event = AuditRecorder(clock=lambda: T0).record(audit_db, entry)
    assert event is not None
    await audit_db.commit()
    await audit_db.execute(clear_personal_data([event.id]))
    await audit_db.commit()

    response = await browser.request("GET", user_path(target.id, "/account-changes"))

    item = response.json()["data"]["items"][0]
    assert item["actor"] == {"id": str(ben.id), "name": "Ben Chen", "deletedCode": None}
    assert item["changes"][0]["afterRemoved"] is True
