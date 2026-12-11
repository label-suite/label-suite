"""A deletion that fails part way leaves nothing behind (spec 06-01, task 3.3).

The deletion is one transaction: a ``user.deleted`` record that cannot be written, an
audit clearing the database refuses, five taken codes in a row, a code another
transaction issued at the same moment, or an account that no longer matches the
conditional update all leave the account, its sessions, links, avatar, deletion record
and audit records exactly as they were. The refusals come from triggers on the test
database (dropped in ``finally``) and from repository subclasses handed to the service's
constructor; nothing in ``app`` is patched.
"""

import uuid
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager
from typing import Any

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import Text, cast, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditActor, AuditEntry, AuditEvent, AuditRecorder
from app.core.auth import Principal
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.modules.account.models import (
    AccountAvatarReclaimCandidate,
    AccountPasswordToken,
    AccountSession,
    User,
    UserDeletionRequest,
)
from app.modules.account.repository import AnonymizedValues, ManagedUserRepository
from app.modules.account.service import (
    AccountUpdateConflictError,
    SessionService,
    UserDeletionService,
)
from tests.conftest import TEST_AUTH_SECRET, TEST_DATABASE_URL
from tests.factories.accounts import add_password_link, add_user
from tests.support.profile import assert_error, set_user
from tests.support.users import admin, refused_audit_writes, user_path

pytestmark = pytest.mark.integration

KEYS = TokenKeys.derive(SecretStr(TEST_AUTH_SECRET))
AVATAR = f"png:{'a' * 32}-{'b' * 32}"
TRIGGER = "audit_events_test_refuse_clearing"


async def _b(db: AsyncSession, actor: User) -> User:
    """An inactive, Google-linked account with a session, a link, an avatar and history."""
    b = await add_user(
        db, email="ann@example.com", name="Ann Lin", is_active=False, google_subject="g-sub-b"
    )
    await set_user(db, b.id, contact_info="Line: ann", avatar_url=AVATAR, google_email="g@x.io")
    db.add(
        AccountSession(
            user_id=b.id,
            started_at=b.created_at,
            last_seen_at=b.created_at,
            source_info='{"address":"203.0.113.7"}',
        )
    )
    await db.commit()
    await add_password_link(db, b, purpose="invite")
    for action, after in (
        ("user.created", {"name": "Ann Lin", "email": "ann@example.com"}),
        ("user.updated", {"name": "Ann L."}),
    ):
        entry = AuditEntry(
            action=action,
            target_type="user",
            target_id=str(b.id),
            actor=AuditActor.user(actor.id, "super_admin"),
            before={"name": "Ann"} if action == "user.updated" else {},
            after=after,
        )
        assert AuditRecorder().record(db, entry) is not None
    await db.commit()
    return b


async def _state(db: AsyncSession, user_id: uuid.UUID) -> tuple[Any, ...]:
    """Everything a deletion would change, freshly read."""

    async def rows(*columns: Any, where: Any) -> list[tuple[Any, ...]]:
        query = select(*columns).where(where).execution_options(populate_existing=True)
        return [tuple(row) for row in (await db.execute(query)).all()]

    return (
        await rows(
            User.name,
            User.email,
            User.contact_info,
            User.avatar_url,
            User.google_subject,
            User.google_email,
            User.hashed_password,
            User.is_active,
            User.credential_version,
            User.anonymized_at,
            User.anonymized_code,
            where=User.id == user_id,
        ),
        await rows(
            AccountSession.revoked_at,
            AccountSession.source_info,
            where=AccountSession.user_id == user_id,
        ),
        await rows(
            AccountPasswordToken.invalidated_at, where=AccountPasswordToken.user_id == user_id
        ),
        await rows(
            AccountAvatarReclaimCandidate.object_key,
            where=AccountAvatarReclaimCandidate.user_id == user_id,
        ),
        await rows(UserDeletionRequest.user_id, where=UserDeletionRequest.user_id == user_id),
        await rows(
            AuditEvent.id,
            AuditEvent.action,
            cast(AuditEvent.pii_values, Text),
            where=AuditEvent.target_id == str(user_id),
        ),
    )


@asynccontextmanager
async def _refused_clearing(db: AsyncSession, event_id: int) -> AsyncIterator[None]:
    """Make the database refuse any update of audit record ``event_id`` inside the block."""
    connection = await db.connection()
    if TEST_DATABASE_URL is None:
        create = [
            f"CREATE TRIGGER {TRIGGER} BEFORE UPDATE ON audit_events WHEN OLD.id = {event_id}"
            " BEGIN SELECT RAISE(ABORT, 'refused by the test'); END"
        ]
        drop = [f"DROP TRIGGER IF EXISTS {TRIGGER}"]
    else:
        create = [
            f"CREATE FUNCTION {TRIGGER}() RETURNS trigger LANGUAGE plpgsql AS $$"
            " BEGIN RAISE EXCEPTION 'refused by the test'; END $$",
            f"CREATE TRIGGER {TRIGGER} BEFORE UPDATE ON audit_events FOR EACH ROW"
            f" WHEN (OLD.id = {event_id}) EXECUTE FUNCTION {TRIGGER}()",
        ]
        drop = [f"DROP TRIGGER IF EXISTS {TRIGGER} ON audit_events", f"DROP FUNCTION {TRIGGER}()"]
    for statement in create:
        await connection.exec_driver_sql(statement)
    await db.commit()
    try:
        yield
    finally:
        connection = await db.connection()
        for statement in drop:
            await connection.exec_driver_sql(statement)
        await db.commit()


async def test_a_record_that_cannot_be_written_fails_the_whole_deletion(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "刪除的紀錄寫不進去": ``500``; B is exactly as before."""
    browser, a = await admin(audit_client, audit_db)
    b = await _b(audit_db, a)
    before = await _state(audit_db, b.id)

    async with refused_audit_writes(audit_db):
        response = await browser.request("DELETE", user_path(b.id), csrf=True)

    assert_error(response, 500, "INTERNAL_ERROR")
    assert await _state(audit_db, b.id) == before


async def test_a_refused_audit_clearing_fails_the_whole_deletion(
    audit_client: httpx.AsyncClient, audit_db: AsyncSession
) -> None:
    """Spec "個資清除失敗時刪除一併失敗": ``500``; B is exactly as before."""
    browser, a = await admin(audit_client, audit_db)
    b = await _b(audit_db, a)
    before = await _state(audit_db, b.id)
    renamed = before[-1][-1][0]

    async with _refused_clearing(audit_db, renamed):
        response = await browser.request("DELETE", user_path(b.id), csrf=True)

    assert_error(response, 500, "INTERNAL_ERROR")
    assert await _state(audit_db, b.id) == before


class _Managed(ManagedUserRepository):
    """A ``ManagedUserRepository`` whose ``code_taken`` or update answer is fixed."""

    def __init__(
        self, session: AsyncSession, *, taken: bool | None = None, anonymize: bool | None = None
    ):
        super().__init__(session)
        self._taken, self._anonymize = taken, anonymize

    async def code_taken(self, code: str) -> bool:
        return await super().code_taken(code) if self._taken is None else self._taken

    async def anonymize_if_deactivated_by_user_id(
        self, user_id: uuid.UUID, values: AnonymizedValues
    ) -> bool:
        if self._anonymize is None:
            return await super().anonymize_if_deactivated_by_user_id(user_id, values)
        return self._anonymize


def _service(
    db: AsyncSession, *, codes: Callable[[], str], managed: ManagedUserRepository | None = None
) -> UserDeletionService:
    sessions = SessionService(db, codec=AccessTokenCodec(KEYS.access), csrf_key=KEYS.csrf)
    return UserDeletionService(db, sessions=sessions, code_source=codes, managed=managed)


def _principal(user: User) -> Principal:
    """Read the ids now: a failed deletion rolls back and expires the test's objects."""
    return Principal(user_id=user.id, session_id=user.id, role="super_admin")


def _cycle(*codes: str) -> Callable[[], str]:
    draws: Iterator[str] = iter(codes)
    return lambda: next(draws)


async def test_five_taken_codes_in_a_row_fail_and_clear_nothing(audit_db: AsyncSession) -> None:
    """Spec "短碼連續撞號": a server fault; B is exactly as before."""
    a = await add_user(audit_db, email="admin@example.com", role="super_admin")
    taken = ["22222A", "33333B", "44444C", "55555D", "66666E"]
    for index, code in enumerate(taken):
        await add_user(
            audit_db,
            email=f"gone{index}@example.com",
            is_active=False,
            anonymized=True,
            deleted_code=code,
        )
    b_id, principal = (await _b(audit_db, a)).id, _principal(a)
    before = await _state(audit_db, b_id)

    with pytest.raises(RuntimeError):
        await _service(audit_db, codes=_cycle(*taken)).delete(principal, b_id)

    assert await _state(audit_db, b_id) == before


async def test_a_code_issued_by_another_deletion_at_once_is_a_conflict(
    audit_db: AsyncSession,
) -> None:
    """Spec "兩次刪除同時配發到同一個短碼": ``409``; B and C are as before."""
    a = await add_user(audit_db, email="admin@example.com", role="super_admin")
    c = await add_user(
        audit_db, email="cee@example.com", is_active=False, anonymized=True, deleted_code="7KQ2MX"
    )
    c_id = c.id
    b_id, principal = (await _b(audit_db, a)).id, _principal(a)
    before = await _state(audit_db, b_id)
    unseen = _Managed(audit_db, taken=False)

    with pytest.raises(AccountUpdateConflictError):
        await _service(audit_db, codes=lambda: "7KQ2MX", managed=unseen).delete(principal, b_id)

    assert await _state(audit_db, b_id) == before
    assert (await _state(audit_db, c_id))[0][0][-1] == "7KQ2MX"


async def test_an_update_that_matches_no_row_is_a_conflict_and_writes_nothing(
    audit_db: AsyncSession,
) -> None:
    """The conditional update is the second guard: no match, ``409``, nothing written."""
    a = await add_user(audit_db, email="admin@example.com", role="super_admin")
    b_id, principal = (await _b(audit_db, a)).id, _principal(a)
    before = await _state(audit_db, b_id)

    with pytest.raises(AccountUpdateConflictError):
        await _service(
            audit_db, codes=lambda: "7KQ2MX", managed=_Managed(audit_db, anonymize=False)
        ).delete(principal, b_id)

    assert await _state(audit_db, b_id) == before
