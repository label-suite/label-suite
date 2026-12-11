"""Integration tests for the data access an account deletion uses (both tiers).

``ManagedUserRepository.anonymize_if_deactivated`` rewrites one row in place only when it
is inactive, not yet anonymised and not the Seeder admin; ``code_taken`` tells whether a
deletion code is in use; ``AccountSessionRepository.clear_source_info_for_user``,
``UserDeletionRequestRepository.add`` and ``AccountChangeRepository.clear_personal_data_of``
touch the one account only. None of them commits: each test commits itself.
"""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditEvent, AuditRecorder, AuditValue
from app.modules.account.models import (
    AccountNotificationPreference,
    AccountSession,
    User,
    UserDeletionRequest,
)
from app.modules.account.repository import (
    AccountChangeRepository,
    AccountSessionRepository,
    AnonymizedValues,
    ManagedUserRepository,
    UserDeletionRequestRepository,
)
from tests.factories.accounts import add_user, reload_user, sessions_of
from tests.support.locked import locked
from tests.support.profile import set_user

pytestmark = pytest.mark.integration

NOW = datetime(2026, 12, 6, 3, 15, tzinfo=UTC)


def _values(user: User, code: str = "7KQ2MX") -> AnonymizedValues:
    return AnonymizedValues(
        code=code, email=f"deleted-{user.id}@invalid", name="已刪除的使用者", anonymized_at=NOW
    )


async def _full(db: AsyncSession, *, is_active: bool = False, seeder: bool = False) -> User:
    """An account holding every kind of personal data a deletion clears."""
    user = await add_user(
        db,
        email="ann@example.com",
        name="Ann Lin",
        is_active=is_active,
        google_subject="g-1",
        role="super_admin" if seeder else "user",
        is_seeder=seeder,
    )
    await set_user(
        db,
        user.id,
        contact_info="Line: ann",
        avatar_url="/api/v1/avatars/avatars/ann.png",
        google_email="ann@gmail.example",
    )
    for key in ("task.assigned", "review.requested"):
        db.add(
            AccountNotificationPreference(
                user_id=user.id, event_key=key, in_app_enabled=False, email_enabled=False
            )
        )
    await db.commit()
    return await reload_user(db, user.id)


def _snapshot(user: User) -> tuple[object, ...]:
    return (
        user.name,
        user.email,
        user.contact_info,
        user.avatar_url,
        user.google_subject,
        user.google_email,
        user.hashed_password,
        user.credential_version,
        user.anonymized_at,
        user.anonymized_code,
        user.is_active,
    )


async def test_an_inactive_account_is_rewritten_in_place(account_db: AsyncSession) -> None:
    user = await _full(account_db)
    created, version = user.created_at, user.credential_version

    changed = await ManagedUserRepository(account_db).anonymize_if_deactivated(
        await locked(account_db, user), _values(user)
    )
    await account_db.commit()

    assert changed is True
    stored = await reload_user(account_db, user.id)
    assert _snapshot(stored) == (
        "已刪除的使用者",
        f"deleted-{user.id}@invalid",
        "",
        None,
        None,
        None,
        None,
        version + 1,
        NOW,
        "7KQ2MX",
        False,
    )
    assert (stored.role, stored.is_seeder, stored.created_at, stored.updated_at) == (
        "user",
        False,
        created,
        NOW,
    )
    switches = await account_db.scalars(
        select(AccountNotificationPreference).where(
            AccountNotificationPreference.user_id == user.id
        )
    )
    assert [(s.in_app_enabled, s.email_enabled) for s in switches] == [(False, False)] * 2


@pytest.mark.parametrize("state", ["active", "anonymised", "seeder"])
async def test_an_account_that_may_not_be_anonymised_is_left_alone(
    account_db: AsyncSession, state: str
) -> None:
    user = await _full(account_db, is_active=state != "anonymised", seeder=state == "seeder")
    if state == "anonymised":
        await set_user(account_db, user.id, anonymized_at=NOW, anonymized_code="R4TW9P")
    before = _snapshot(await reload_user(account_db, user.id))

    changed = await ManagedUserRepository(account_db).anonymize_if_deactivated(
        await locked(account_db, user), _values(user)
    )
    await account_db.commit()

    assert changed is False
    assert _snapshot(await reload_user(account_db, user.id)) == before


async def test_an_unknown_account_is_not_anonymised(account_db: AsyncSession) -> None:
    ghost = User(id=uuid.uuid4())

    assert (
        await ManagedUserRepository(account_db).anonymize_if_deactivated_by_user_id(
            ghost.id, _values(ghost)
        )
        is False
    )


async def test_code_taken_tells_whether_a_code_is_in_use(account_db: AsyncSession) -> None:
    await add_user(account_db, is_active=False, anonymized=True, deleted_code="7KQ2MX")
    repository = ManagedUserRepository(account_db)

    assert await repository.code_taken("7KQ2MX") is True
    assert await repository.code_taken("R4TW9P") is False


def _session(user_id: uuid.UUID, at: datetime) -> AccountSession:
    return AccountSession(
        user_id=user_id, started_at=at, last_seen_at=at, source_info='{"address":"203.0.113.7"}'
    )


async def test_source_info_is_cleared_for_that_account_only(account_db: AsyncSession) -> None:
    b = await add_user(account_db, email="bee@example.com")
    c = await add_user(account_db, email="cee@example.com")
    account_db.add_all([_session(b.id, NOW), _session(b.id, NOW), _session(c.id, NOW)])
    await account_db.commit()
    repository = AccountSessionRepository(account_db)

    cleared = await repository.clear_source_info_for_user(await locked(account_db, b))
    await account_db.commit()

    assert cleared == 2
    assert [s.source_info for s in await sessions_of(account_db, b.id)] == [None, None]
    assert [s.source_info for s in await sessions_of(account_db, c.id)] != [None]
    assert await repository.clear_source_info_for_user(await locked(account_db, b)) == 0


async def test_a_deletion_request_is_recorded(account_db: AsyncSession) -> None:
    user_id = uuid.uuid4()

    await UserDeletionRequestRepository(account_db).add_by_user_id(user_id, NOW)
    await account_db.commit()

    rows = list(await account_db.scalars(select(UserDeletionRequest)))
    assert [(row.user_id, row.requested_at) for row in rows] == [(user_id, NOW)]


async def _record(
    db: AsyncSession,
    target: User,
    action: str,
    at: datetime,
    before: dict[str, AuditValue],
    after: dict[str, AuditValue],
) -> int:
    entry = AuditEntry(
        action=action,
        target_type="user",
        target_id=str(target.id),
        actor=AuditActor.system(),
        before=before,
        after=after,
    )
    event = AuditRecorder(clock=lambda: at).record(db, entry)
    assert event is not None
    await db.commit()
    return event.id


async def _kept(db: AsyncSession) -> dict[int, bool]:
    rows = await db.execute(
        select(AuditEvent.id, AuditEvent.pii_values).execution_options(populate_existing=True)
    )
    return {event_id: pii is not None for event_id, pii in rows.all()}


async def test_the_audit_personal_data_of_one_account_is_cleared(
    audit_db: AsyncSession,
) -> None:
    b = await add_user(audit_db, email="bee@example.com")
    c = await add_user(audit_db, email="cee@example.com")
    created = await _record(
        audit_db, b, "user.created", NOW, {}, {"name": "Bee", "email": "bee@example.com"}
    )
    renamed = await _record(
        audit_db, b, "user.updated", NOW + timedelta(minutes=1), {"name": "Bee"}, {"name": "Bea"}
    )
    status = await _record(
        audit_db, b, "user.deactivated", NOW, {"is_active": True}, {"is_active": False}
    )
    theirs = await _record(
        audit_db, c, "user.created", NOW, {}, {"name": "Cee", "email": "cee@example.com"}
    )
    repository = AccountChangeRepository(audit_db)

    cleared = await repository.clear_personal_data_of(await locked(audit_db, b))
    await audit_db.commit()

    assert cleared == 2
    assert await _kept(audit_db) == {created: False, renamed: False, status: False, theirs: True}
    assert await repository.clear_personal_data_of(await locked(audit_db, b)) == 0
