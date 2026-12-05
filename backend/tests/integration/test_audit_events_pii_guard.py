"""Integration tests for the one update the ``audit_events`` triggers let through.

Covers spec ``audit-log`` "寫入後的紀錄無法修改或刪除" (five Scenarios): clearing
``pii_values`` to SQL ``NULL`` with every other column unchanged succeeds, and any other
change made together with it, writing a value back, writing JSON ``null`` or another
value, and deleting are rejected by the database on both tiers. ``TRUNCATE`` exists on
PostgreSQL only, so that test is collected only in a PostgreSQL run. The nullable
``task_id`` and ``request_id`` are also tested from ``NULL`` to a value and back, because
an ``=`` comparison would miss those changes where ``IS`` does not.

Audit rows cannot be deleted, so the module shares one engine and calls
``reset_audit_schema`` on entry and on exit; tests only look at rows they wrote.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
import pytest_asyncio
from sqlalchemy import JSON, delete, func, insert, null, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.audit import AuditEvent
from app.core.db import create_engine
from app.modules.account.models import User
from tests.conftest import TEST_DATABASE_URL, make_test_database_settings
from tests.integration.conftest import reset_audit_schema

pytestmark = [pytest.mark.integration, pytest.mark.asyncio(loop_scope="module")]

WHEN = datetime(2026, 12, 5, 10, 0, 0, 123456, tzinfo=UTC)
COLUMNS = [AuditEvent.__table__.c[name] for name in AuditEvent.__table__.c.keys()]
SUMMARY = {
    "changes": {"email": {"from": None, "to": None}, "name": {"from": None, "to": None}},
    "details": {},
    "pii": {"changes": {"email": ["from", "to"], "name": ["from", "to"]}, "details": []},
}
VALUES = {
    "changes": {
        "email": {"from": "amy@example.com", "to": "amy.chen@example.com"},
        "name": {"from": "Amy", "to": "Amy Chen"},
    },
    "details": {},
}


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def guard_engine(tmp_path_factory: pytest.TempPathFactory) -> AsyncIterator[AsyncEngine]:
    """Yield one engine at head with an empty audit table; reset and dispose it on exit."""
    engine = create_engine(make_test_database_settings(tmp_path_factory.mktemp("guard")))
    try:
        await reset_audit_schema(engine)
        yield engine
    finally:
        try:
            await reset_audit_schema(engine)
        finally:
            await engine.dispose()


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def actors(guard_engine: AsyncEngine) -> tuple[uuid.UUID, uuid.UUID]:
    """Two accounts a row can name as its actor."""
    ids = (uuid.uuid4(), uuid.uuid4())
    async with guard_engine.begin() as conn:
        await conn.execute(
            insert(User),
            [
                {
                    "id": user_id,
                    "email": f"guard-{user_id.hex[:12]}@example.test",
                    "name": "Guard Example",
                    "role": "user",
                    "is_active": True,
                    "created_at": WHEN,
                    "updated_at": WHEN,
                }
                for user_id in ids
            ],
        )
    return ids


def _row(actor: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    return {
        "actor_user_id": actor,
        "actor_role": "user",
        "action": "user.updated",
        "task_id": uuid.uuid4(),
        "target_type": "user",
        "target_id": uuid.uuid4().hex,
        "payload_summary": SUMMARY,
        "pii_values": VALUES,
        "request_id": "req-guard-1",
        "occurred_at": WHEN,
    } | overrides


async def _insert(engine: AsyncEngine, row: dict[str, Any]) -> int:
    async with engine.begin() as conn:
        result = await conn.execute(insert(AuditEvent).returning(AuditEvent.id), [row])
        return int(result.scalar_one())


async def _read(engine: AsyncEngine, row_id: int) -> tuple[Any, ...]:
    async with engine.connect() as conn:
        found = await conn.execute(select(*COLUMNS).where(AuditEvent.id == row_id))
        return tuple(found.one())


PII_INDEX = list(AuditEvent.__table__.c.keys()).index("pii_values")


def _other_columns(row: tuple[Any, ...]) -> tuple[Any, ...]:
    """Return the ten columns of ``row`` other than ``pii_values``."""
    return row[:PII_INDEX] + row[PII_INDEX + 1 :]


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return int((await conn.execute(select(func.count()).select_from(AuditEvent))).scalar_one())


async def _execute(engine: AsyncEngine, statement: Any) -> None:
    async with engine.begin() as conn:
        await conn.execute(statement)


def _clear(row_id: int) -> Any:
    return update(AuditEvent).where(AuditEvent.id == row_id).values(pii_values=null())


async def _clear_with_orm(engine: AsyncEngine, row_id: int) -> None:
    async with async_sessionmaker(engine)() as session:
        event = await session.get(AuditEvent, row_id)
        assert event is not None
        event.pii_values = None
        await session.commit()


@pytest.mark.parametrize("kind", ["core", "orm", "raw"])
async def test_clearing_personal_data_is_the_one_allowed_update(
    guard_engine: AsyncEngine, actors: tuple[uuid.UUID, uuid.UUID], kind: str
) -> None:
    row_id = await _insert(guard_engine, _row(actors[0]))
    before = await _read(guard_engine, row_id)
    count = await _count(guard_engine)

    if kind == "core":
        await _execute(guard_engine, _clear(row_id))
    elif kind == "orm":
        await _clear_with_orm(guard_engine, row_id)
    else:
        statement = text("UPDATE audit_events SET pii_values = NULL WHERE id = :id")
        await _execute(guard_engine, statement.bindparams(id=row_id))

    after = await _read(guard_engine, row_id)
    assert (before[PII_INDEX], after[PII_INDEX]) == (VALUES, None)
    assert _other_columns(after) == _other_columns(before)
    assert await _count(guard_engine) == count


def _other_column_changes(
    actors: tuple[uuid.UUID, uuid.UUID],
) -> dict[str, tuple[dict[str, Any], dict[str, Any]]]:
    """Return, per case, the row to write and the other-column change to clear it with."""
    base = _row(actors[0])
    return {
        "id": (base, {"id": 10_000_000 + uuid.uuid4().int % 1_000_000}),
        "actor_user_id": (base, {"actor_user_id": actors[1]}),
        "actor_role": (base, {"actor_role": "super_admin"}),
        "action": (base, {"action": "user.created"}),
        "task_id": (base, {"task_id": uuid.uuid4()}),
        "task_id null to value": (_row(actors[0], task_id=None), {"task_id": uuid.uuid4()}),
        "task_id value to null": (base, {"task_id": None}),
        "target_type": (base, {"target_type": "member"}),
        "target_id": (base, {"target_id": uuid.uuid4().hex}),
        "payload_summary": (base, {"payload_summary": {"changes": {}, "details": {}}}),
        "request_id": (base, {"request_id": "req-guard-2"}),
        "request_id null to value": (_row(actors[0], request_id=None), {"request_id": "req-x"}),
        "request_id value to null": (base, {"request_id": None}),
        "occurred_at": (base, {"occurred_at": WHEN + timedelta(seconds=1)}),
    }


OTHER_COLUMN_CASES = list(_other_column_changes((uuid.uuid4(), uuid.uuid4())))


@pytest.mark.parametrize("case", OTHER_COLUMN_CASES)
async def test_clearing_while_changing_another_column_is_rejected(
    guard_engine: AsyncEngine, actors: tuple[uuid.UUID, uuid.UUID], case: str
) -> None:
    row, change = _other_column_changes(actors)[case]
    row_id = await _insert(guard_engine, row)
    before = await _read(guard_engine, row_id)
    count = await _count(guard_engine)

    with pytest.raises(IntegrityError):
        await _execute(guard_engine, _clear(row_id).values(**change))

    assert await _read(guard_engine, row_id) == before
    assert await _count(guard_engine) == count


@pytest.mark.parametrize("value", [VALUES, {"changes": {}, "details": {}}])
async def test_cleared_personal_data_cannot_be_written_back(
    guard_engine: AsyncEngine, actors: tuple[uuid.UUID, uuid.UUID], value: dict[str, Any]
) -> None:
    row_id = await _insert(guard_engine, _row(actors[0]))
    await _execute(guard_engine, _clear(row_id))
    cleared = await _read(guard_engine, row_id)

    with pytest.raises(IntegrityError):
        await _execute(
            guard_engine,
            update(AuditEvent).where(AuditEvent.id == row_id).values(pii_values=value),
        )

    assert await _read(guard_engine, row_id) == cleared


SET_JSON_TEXT = {
    "postgresql": "UPDATE audit_events SET pii_values = CAST(:value AS json) WHERE id = :id",
    "sqlite": "UPDATE audit_events SET pii_values = :value WHERE id = :id",
}
"""A direct update that stores ``value`` as JSON text, bypassing ``none_as_null``."""


@pytest.mark.parametrize("value", ["null", '{"changes": {}, "details": {}}'])
async def test_personal_data_cannot_become_json_null_or_other_content(
    guard_engine: AsyncEngine, actors: tuple[uuid.UUID, uuid.UUID], value: str
) -> None:
    row_id = await _insert(guard_engine, _row(actors[0]))
    before = await _read(guard_engine, row_id)
    statement = text(SET_JSON_TEXT[guard_engine.dialect.name]).bindparams(value=value, id=row_id)

    with pytest.raises(IntegrityError):
        await _execute(guard_engine, statement)

    assert await _read(guard_engine, row_id) == before


async def test_personal_data_cannot_become_json_null_through_the_orm_constant(
    guard_engine: AsyncEngine, actors: tuple[uuid.UUID, uuid.UUID]
) -> None:
    row_id = await _insert(guard_engine, _row(actors[0]))
    before = await _read(guard_engine, row_id)

    with pytest.raises(IntegrityError):
        await _execute(
            guard_engine,
            update(AuditEvent).where(AuditEvent.id == row_id).values(pii_values=JSON.NULL),
        )

    assert await _read(guard_engine, row_id) == before


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE audit_events SET action = 'x' WHERE id = :id",
        "DELETE FROM audit_events WHERE id = :id",
        "DELETE FROM audit_events",
    ],
)
@pytest.mark.parametrize("cleared", [False, True], ids=["with-values", "cleared"])
async def test_a_row_with_personal_data_cannot_be_changed_or_deleted(
    guard_engine: AsyncEngine,
    actors: tuple[uuid.UUID, uuid.UUID],
    statement: str,
    cleared: bool,
) -> None:
    row_id = await _insert(guard_engine, _row(actors[0]))
    if cleared:
        await _execute(guard_engine, _clear(row_id))
    before = await _read(guard_engine, row_id)
    count = await _count(guard_engine)

    with pytest.raises(IntegrityError):
        bound = text(statement)
        if ":id" in statement:
            bound = bound.bindparams(id=row_id)
        await _execute(guard_engine, bound)

    assert await _read(guard_engine, row_id) == before
    assert await _count(guard_engine) == count


async def test_a_core_delete_of_a_row_with_personal_data_is_rejected(
    guard_engine: AsyncEngine, actors: tuple[uuid.UUID, uuid.UUID]
) -> None:
    row_id = await _insert(guard_engine, _row(actors[0]))
    count = await _count(guard_engine)

    with pytest.raises(IntegrityError):
        await _execute(guard_engine, delete(AuditEvent).where(AuditEvent.id == row_id))

    assert await _count(guard_engine) == count


if TEST_DATABASE_URL is not None:
    # SQLite has no TRUNCATE, so a SQLite run does not collect this test at all.

    async def test_truncate_of_rows_with_personal_data_is_rejected_on_postgresql(
        guard_engine: AsyncEngine, actors: tuple[uuid.UUID, uuid.UUID]
    ) -> None:
        await _insert(guard_engine, _row(actors[0]))
        count = await _count(guard_engine)

        with pytest.raises(IntegrityError):
            await _execute(guard_engine, text("TRUNCATE audit_events"))

        assert await _count(guard_engine) == count
