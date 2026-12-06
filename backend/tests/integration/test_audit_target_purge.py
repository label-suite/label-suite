"""Integration tests for selecting one target's kept personal data (both tiers).

``personal_data_of_target`` is what an account deletion uses to clear, in its own
transaction, the personal data the audit log still holds about the deleted account
(spec ``audit-log`` "帳號刪除時當下清除這個帳號的個資"). Records are written through
``AuditRecorder`` with fixed clocks; the selection and ``clear_personal_data`` run on an
async session the test owns. Audit rows cannot be deleted, so every test starts and ends
with ``reset_audit_schema``.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.audit import AuditActor, AuditEntry, AuditEvent, AuditRecorder
from app.core.audit_retention import clear_personal_data, personal_data_of_target
from tests.integration.conftest import reset_audit_schema

pytestmark = pytest.mark.integration

AT = datetime(2026, 11, 4, 1, 0, tzinfo=UTC)


@pytest.fixture
async def audit_session(db_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield a session at head on an empty audit table; reset again on exit."""
    await reset_audit_schema(db_engine)
    try:
        async with async_sessionmaker(db_engine, expire_on_commit=False)() as session:
            yield session
    finally:
        await reset_audit_schema(db_engine)


async def _record(
    session: AsyncSession,
    target_id: str,
    at: datetime,
    *,
    action: str = "user.updated",
) -> int:
    """Write one record about ``target_id``; ``user.updated`` carries a name and an Email."""
    personal = action != "user.deactivated"
    entry = AuditEntry(
        action=action,
        target_type="user",
        target_id=target_id,
        actor=AuditActor.system(),
        before={"name": "Ann Lin", "email": "ann@example.com"} if personal else {"is_active": True},
        after={"name": "Ann L.", "email": "ann@example.com"} if personal else {"is_active": False},
    )
    event = AuditRecorder(clock=lambda: at).record(session, entry)
    assert event is not None
    await session.commit()
    return event.id


async def _selected(session: AsyncSession, target_id: str, limit: int = 1000) -> list[int]:
    return list(await session.scalars(personal_data_of_target("user", target_id, limit)))


async def _kept(session: AsyncSession, event_id: int) -> bool:
    query = select(AuditEvent.pii_values).where(AuditEvent.id == event_id)
    return (await session.execute(query)).scalar_one() is not None


async def test_only_the_targets_kept_records_are_selected_oldest_first(
    audit_session: AsyncSession,
) -> None:
    target, other = uuid.uuid4().hex, uuid.uuid4().hex
    newer = await _record(audit_session, target, AT + timedelta(days=2))
    older = await _record(audit_session, target, AT)
    tied = await _record(audit_session, target, AT)
    await _record(audit_session, target, AT, action="user.deactivated")
    await _record(audit_session, other, AT)
    cleared = await _record(audit_session, target, AT - timedelta(days=1))
    await audit_session.execute(clear_personal_data([cleared]))
    await audit_session.commit()

    assert await _selected(audit_session, target) == [older, tied, newer]


async def test_the_limit_caps_one_selection(audit_session: AsyncSession) -> None:
    target = uuid.uuid4().hex
    ids = [await _record(audit_session, target, AT + timedelta(minutes=i)) for i in range(3)]

    assert await _selected(audit_session, target, limit=2) == ids[:2]


async def test_selecting_and_clearing_until_empty_clears_only_that_target(
    audit_session: AsyncSession,
) -> None:
    target, other = uuid.uuid4().hex, uuid.uuid4().hex
    mine = [await _record(audit_session, target, AT + timedelta(minutes=i)) for i in range(5)]
    theirs = await _record(audit_session, other, AT)

    batches = 0
    while ids := await _selected(audit_session, target, limit=2):
        await audit_session.execute(clear_personal_data(ids))
        batches += 1
    await audit_session.commit()

    assert batches == 3
    assert await _selected(audit_session, target) == []
    assert [await _kept(audit_session, event_id) for event_id in mine] == [False] * 5
    assert await _kept(audit_session, theirs)
    assert await _selected(audit_session, other) == [theirs]
