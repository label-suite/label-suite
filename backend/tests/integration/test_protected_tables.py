"""Integration tests for the test cleanup of protected tables (annotation-history D8).

``triggers_lifted`` is the only way any code of this repository gets past the triggers of an
append-only table, so a cleanup that fails halfway must leave both the rows and the triggers
behind. SQLite is the hard case: its driver opens no transaction for ``DROP TRIGGER``.
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.audit import AuditEvent
from app.modules.task.models import Submission
from tests.integration.conftest import reset_audit_schema
from tests.support.protected_tables import delete_rows, triggers_lifted

pytestmark = pytest.mark.integration

TABLE = AuditEvent.__tablename__
RECORD = {
    "actor_role": "system",
    "action": "account.deleted",
    "target_type": "user",
    "target_id": "target",
    "payload_summary": {},
    "occurred_at": datetime(2026, 12, 23, tzinfo=UTC),
}


@pytest.fixture
async def audited_engine(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database with exactly one audit record."""
    await reset_audit_schema(migrated_engine)
    async with migrated_engine.begin() as conn:
        await conn.execute(insert(AuditEvent).values(RECORD))
    try:
        yield migrated_engine
    finally:
        await reset_audit_schema(migrated_engine)


async def _records(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return (await conn.execute(select(func.count()).select_from(AuditEvent))).scalar_one()


async def _assert_protected(engine: AsyncEngine) -> None:
    with pytest.raises(IntegrityError, match="append-only"):
        async with engine.begin() as conn:
            await conn.execute(delete(AuditEvent))


async def test_the_triggers_are_back_after_the_cleanup(audited_engine: AsyncEngine) -> None:
    async with audited_engine.begin() as conn:
        async with triggers_lifted(conn, TABLE):
            await conn.execute(delete(AuditEvent))
        left = await conn.scalar(select(func.count()).select_from(AuditEvent))
        await conn.execute(insert(AuditEvent).values(RECORD))

    assert left == 0
    await _assert_protected(audited_engine)
    assert await _records(audited_engine) == 1


async def test_a_cleanup_that_fails_as_the_first_action_brings_rows_and_triggers_back(
    audited_engine: AsyncEngine,
) -> None:
    """Lifting the triggers is the first statement of the transaction, and the block fails."""
    with pytest.raises(RuntimeError, match="halfway"):
        async with audited_engine.begin() as conn, triggers_lifted(conn, TABLE):
            await conn.execute(delete(AuditEvent))
            raise RuntimeError("halfway")

    assert await _records(audited_engine) == 1
    await _assert_protected(audited_engine)


async def test_a_failure_before_the_first_delete_brings_the_triggers_back(
    audited_engine: AsyncEngine,
) -> None:
    with pytest.raises(RuntimeError, match="halfway"):
        async with audited_engine.begin() as conn, triggers_lifted(conn, TABLE):
            raise RuntimeError("halfway")

    await _assert_protected(audited_engine)


async def test_a_table_without_triggers_can_be_emptied_too(audited_engine: AsyncEngine) -> None:
    async with audited_engine.begin() as conn, triggers_lifted(conn, Submission.__tablename__):
        await delete_rows(conn, (Submission,))
