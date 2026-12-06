"""Integration tests for ``listAccountChanges`` (spec 06-01, task 2.3).

Records are written the way the services write them, through ``AuditRecorder`` with the
shipped registry, then read through the production app: only the target's records,
newest first, exactly five keys each, never ``details``, the request ID or the actor's
role, and the actor's current name.
"""

import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditRecorder, AuditValue
from app.core.audit_retention import clear_personal_data
from app.modules.account.models import User
from tests.factories.accounts import add_user
from tests.support.profile import assert_error, set_user
from tests.support.users import USERS_PATH, admin, member, user_path

pytestmark = pytest.mark.integration

T0 = datetime(2026, 11, 4, 1, 0, tzinfo=UTC)
CHANGE_KEYS = {"id", "occurredAt", "action", "actor", "changes"}
FIELD_KEYS = {"field", "before", "after", "beforeRemoved", "afterRemoved"}


async def _record(
    db: AsyncSession,
    actor: User,
    target: User,
    action: str,
    at: datetime,
    *,
    before: dict[str, AuditValue] | None = None,
    after: dict[str, AuditValue] | None = None,
    details: dict[str, AuditValue] | None = None,
) -> int:
    entry = AuditEntry(
        action=action,
        target_type="user",
        target_id=str(target.id),
        actor=AuditActor.user(actor.id, "super_admin"),
        before=before or {},
        after=after or {},
        details=details or {},
    )
    event = AuditRecorder(clock=lambda: at).record(db, entry)
    assert event is not None
    await db.commit()
    return event.id


async def _clear(db: AsyncSession, *event_ids: int) -> None:
    """Clear the personal data of the given records the way the daily purge does."""
    result = await db.execute(clear_personal_data(event_ids))
    assert result.rowcount == len(event_ids)  # type: ignore[attr-defined]
    await db.commit()


def _field(
    field: str,
    before: str | None,
    after: str | None,
    *,
    before_removed: bool = False,
    after_removed: bool = False,
) -> dict[str, object]:
    return {
        "field": field,
        "before": before,
        "after": after,
        "beforeRemoved": before_removed,
        "afterRemoved": after_removed,
    }


def _changes(path_user: User) -> str:
    return user_path(path_user.id, "/account-changes")


async def test_each_kind_of_change_reads_back_with_its_before_and_after(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, me = await admin(audit_client, audit_db, name="Ben Chen")
    target = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    created = {"name": "Ann Lin", "email": "ann@example.com", "role": "user", "is_active": True}
    await _record(
        audit_db, me, target, "user.created", T0, after=created, details={"delivery": "sent"}
    )
    await _record(
        audit_db,
        me,
        target,
        "user.updated",
        T0 + timedelta(minutes=1),
        before={"name": "Ann Lin", "email": "ann@example.com"},
        after={"name": "Ann Lin", "email": "ann.lin@example.com"},
    )
    await _record(
        audit_db,
        me,
        target,
        "user.deactivated",
        T0 + timedelta(minutes=2),
        before={"is_active": True},
        after={"is_active": False},
    )
    await _record(
        audit_db,
        me,
        target,
        "user.activated",
        T0 + timedelta(minutes=3),
        before={"is_active": False},
        after={"is_active": True},
    )
    await _record(
        audit_db,
        me,
        target,
        "user.role_changed",
        T0 + timedelta(minutes=4),
        before={"role": "user"},
        after={"role": "super_admin"},
    )
    await _record(
        audit_db,
        me,
        target,
        "user.setup_mail_resent",
        T0 + timedelta(minutes=5),
        details={"delivery": "not_configured"},
    )

    response = await browser.request("GET", _changes(target))

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert (data["total"], data["hasMore"]) == (6, False)
    items = data["items"]
    assert all(set(item) == CHANGE_KEYS for item in items)
    assert all(set(change) == FIELD_KEYS for item in items for change in item["changes"])
    assert all(
        item["actor"] == {"id": str(me.id), "name": "Ben Chen", "deletedCode": None}
        for item in items
    )
    assert [(item["action"], item["changes"]) for item in items] == [
        ("setupMailResent", []),
        ("roleChanged", [_field("role", "user", "super_admin")]),
        ("activated", [_field("status", "inactive", "active")]),
        ("deactivated", [_field("status", "active", "inactive")]),
        (
            "updated",
            [_field("email", "ann@example.com", "ann.lin@example.com")],
        ),
        (
            "created",
            [
                _field("name", None, "Ann Lin"),
                _field("email", None, "ann@example.com"),
                _field("role", None, "user"),
                _field("status", None, "active"),
            ],
        ),
    ]
    assert items[-1]["occurredAt"] == "2026-11-04T01:00:00.000Z"
    assert all(isinstance(item["id"], str) and item["id"].isdigit() for item in items)
    for text in ("details", "delivery", "not_configured", "requestId", "actorRole"):
        assert text not in response.text


async def test_only_the_target_accounts_records_are_listed(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S55] Only the target account's records are listed."""
    browser, me = await admin(audit_client, audit_db)
    b = await add_user(audit_db, email="b@example.com", name="Bee")
    c = await add_user(audit_db, email="c@example.com", name="Cee")
    await _record(
        audit_db, me, b, "user.updated", T0, before={"name": "Bee"}, after={"name": "Bea"}
    )
    await _record(
        audit_db, me, c, "user.updated", T0, before={"name": "Cee"}, after={"name": "Cea"}
    )

    response = await browser.request("GET", _changes(b))

    items = response.json()["data"]["items"]
    assert [item["changes"] for item in items] == [[_field("name", "Bee", "Bea")]]


async def test_an_account_with_no_records_is_an_empty_page(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S58] An account with no records is an empty 200 page."""
    browser, _ = await admin(audit_client, audit_db)
    d = await add_user(audit_db, email="d@example.com")

    response = await browser.request("GET", _changes(d))

    assert response.status_code == 200
    assert response.json()["data"] == {
        "items": [],
        "total": 0,
        "limit": 20,
        "offset": 0,
        "hasMore": False,
        "totalPages": 0,
        "nextOffset": None,
    }


async def test_records_are_newest_first_and_paged(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, me = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="t@example.com", name="n0")
    for minute in range(3):
        await _record(
            audit_db,
            me,
            target,
            "user.updated",
            T0 + timedelta(minutes=minute % 2),
            before={"name": f"n{minute}"},
            after={"name": f"n{minute + 1}"},
        )

    first = await browser.request("GET", _changes(target), params={"limit": 2})
    second = await browser.request("GET", _changes(target), params={"limit": 2, "offset": 2})

    afters = [
        item["changes"][0]["after"]
        for page in (first, second)
        for item in page.json()["data"]["items"]
    ]
    assert afters == ["n2", "n3", "n1"]
    assert first.json()["data"]["nextOffset"] == 2


async def test_a_deleted_actor_shows_only_the_deletion_code(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)
    former = await add_user(audit_db, email="former@example.com", role="super_admin")
    target = await add_user(audit_db, email="t@example.com", name="Old")
    await _record(
        audit_db, former, target, "user.updated", T0, before={"name": "Old"}, after={"name": "New"}
    )
    await set_user(
        audit_db,
        former.id,
        name="已刪除的使用者",
        is_active=False,
        anonymized_at=T0 + timedelta(days=1),
        anonymized_code="R4TW9P",
    )

    response = await browser.request("GET", _changes(target))

    actor = response.json()["data"]["items"][0]["actor"]
    assert actor == {"id": str(former.id), "name": None, "deletedCode": "R4TW9P"}
    assert "已刪除的使用者" not in response.text


async def test_an_unknown_account_is_not_found(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)

    response = await browser.request("GET", user_path(uuid.uuid4(), "/account-changes"))

    assert_error(response, 404, "NOT_FOUND")


@pytest.mark.parametrize("params", [{"limit": 101}, {"limit": 0}, {"offset": -1}])
async def test_paging_out_of_range_is_422(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession, params: dict[str, int]
) -> None:
    browser, me = await admin(audit_client, audit_db)

    response = await browser.request("GET", _changes(me), params=params)

    assert_error(response, 422, "VALIDATION_FAILED")


ORIGINALS = ("Ann Lin", "Ann Old", "ann@example.com", "ann.old@example.com")


async def test_cleared_values_show_as_removed_and_never_carry_the_original(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S62] A cleared name and Email read as null with their removed flags set."""
    browser, me = await admin(audit_client, audit_db, name="Ben Chen")
    target = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    event_id = await _record(
        audit_db,
        me,
        target,
        "user.updated",
        T0,
        before={"name": "Ann Old", "email": "ann.old@example.com"},
        after={"name": "Ann Lin", "email": "ann@example.com"},
    )
    await _clear(audit_db, event_id)

    response = await browser.request("GET", _changes(target))

    assert response.status_code == 200, response.text
    (item,) = response.json()["data"]["items"]
    assert [change["field"] for change in item["changes"]] == ["name", "email"]
    assert item["changes"] == [
        _field("name", None, None, before_removed=True, after_removed=True),
        _field("email", None, None, before_removed=True, after_removed=True),
    ]
    assert (item["action"], item["occurredAt"]) == ("updated", "2026-11-04T01:00:00.000Z")
    assert item["actor"] == {"id": str(me.id), "name": "Ben Chen", "deletedCode": None}
    assert not any(original in response.text for original in ORIGINALS)


async def test_a_created_record_separates_cleared_values_from_values_never_there(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S62] A new account's ``before`` was never there; only ``after`` is removed."""
    browser, me = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    event_id = await _record(
        audit_db,
        me,
        target,
        "user.created",
        T0,
        after={"name": "Ann Lin", "email": "ann@example.com", "role": "user", "is_active": True},
    )
    await _clear(audit_db, event_id)

    response = await browser.request("GET", _changes(target))

    (item,) = response.json()["data"]["items"]
    assert item["changes"] == [
        _field("name", None, None, after_removed=True),
        _field("email", None, None, after_removed=True),
        _field("role", None, "user"),
        _field("status", None, "active"),
    ]
    assert "Ann Lin" not in response.text


async def test_values_within_retention_keep_their_original_and_false_flags(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S62] Only the cleared record is marked; a newer record shows its values."""
    browser, me = await admin(audit_client, audit_db)
    target = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    old = await _record(
        audit_db, me, target, "user.updated", T0, before={"name": "Ann Old"}, after={"name": "Ann"}
    )
    await _record(
        audit_db,
        me,
        target,
        "user.updated",
        T0 + timedelta(days=400),
        before={"name": "Ann"},
        after={"name": "Ann Lin"},
    )
    await _clear(audit_db, old)

    response = await browser.request("GET", _changes(target))

    newer, older = response.json()["data"]["items"]
    assert newer["changes"] == [_field("name", "Ann", "Ann Lin")]
    assert older["changes"] == [_field("name", None, None, before_removed=True, after_removed=True)]


async def test_other_changes_are_not_affected_by_a_purge(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """[06-01-S63] Role and status records keep their values and the actor keeps a name."""
    browser, me = await admin(audit_client, audit_db, name="Ben Chen")
    target = await add_user(audit_db, email="ann@example.com", name="Ann Lin")
    created = await _record(
        audit_db,
        me,
        target,
        "user.created",
        T0,
        after={"name": "Ann Lin", "email": "ann@example.com", "role": "user", "is_active": True},
    )
    await _record(
        audit_db,
        me,
        target,
        "user.deactivated",
        T0 + timedelta(minutes=1),
        before={"is_active": True},
        after={"is_active": False},
    )
    await _record(
        audit_db,
        me,
        target,
        "user.role_changed",
        T0 + timedelta(minutes=2),
        before={"role": "user"},
        after={"role": "super_admin"},
    )
    await _clear(audit_db, created)

    response = await browser.request("GET", _changes(target))

    role, status, _ = response.json()["data"]["items"]
    assert role["changes"] == [_field("role", "user", "super_admin")]
    assert status["changes"] == [_field("status", "active", "inactive")]
    assert (
        role["actor"]
        == status["actor"]
        == {"id": str(me.id), "name": "Ben Chen", "deletedCode": None}
    )


async def test_a_platform_member_is_refused_with_no_data(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, user = await member(audit_client, audit_db)

    response = await browser.request("GET", _changes(user))

    assert_error(response, 403, "PERMISSION_DENIED")


async def test_an_unauthenticated_request_is_401(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    target = await add_user(audit_db, email="ann@example.com")

    response = await audit_client.get(_changes(target))

    assert_error(response, 401, "AUTH_REQUIRED")


async def test_a_user_id_that_is_not_a_uuid_is_422(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    browser, _ = await admin(audit_client, audit_db)

    response = await browser.request("GET", f"{USERS_PATH}/not-a-uuid/account-changes")

    assert_error(response, 422, "VALIDATION_FAILED")
