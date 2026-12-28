"""Integration tests for the ``audit_events`` table and its append-only triggers.

Covers spec ``database-migration`` "稽核紀錄表在兩種資料庫上可升可降" (four Scenarios) and
spec ``audit-log`` "寫入後的紀錄無法修改或刪除" (both Scenarios) and "操作者與角色不一致的列
被資料庫拒絕", plus the foreign key to ``users`` and inserts that reuse an existing ``id``.
Every test runs on SQLite and on PostgreSQL, except the ``TRUNCATE`` test, which only
exists in a PostgreSQL run, and the ``REPLACE`` and non-positive ``id`` tests, which only
exist in a SQLite run: ``TRUNCATE`` and ``REPLACE`` exist on one tier only, and only
SQLite reports an auto-incremented ``id`` as ``-1`` inside an insert trigger.

Audit rows cannot be deleted, so the module shares one engine and calls
``reset_audit_schema`` on entry and on exit (design D8). Tests never delete rows: they
assert on row-count differences or on rows they wrote themselves, and a Scenario that
needs an empty table resets the database itself.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import pytest
import pytest_asyncio
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Connection, delete, func, insert, inspect, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.audit import AuditEvent
from app.core.db import Base, create_engine
from app.modules.account.models import User
from tests.conftest import TEST_DATABASE_URL, make_test_database_settings, run_alembic
from tests.integration.conftest import AUDIT_PRIOR_REVISION, reset_audit_schema

pytestmark = [pytest.mark.integration, pytest.mark.asyncio(loop_scope="module")]

TABLE = "audit_events"
WHEN = datetime(2026, 12, 4, 8, 30, 15, 123456, tzinfo=UTC)
TABLES_BELOW = {
    "alembic_version",
    "users",
    "account_session",
    "account_refresh_token",
    "account_registration_request",
    "account_password_token",
    "account_password_reset_request",
    "account_notification_preference",
    "account_email_change_request",
    "account_avatar_reclaim_candidate",
    "account_avatar_orphan_scan_cursor",
    "admin_role_permission",
    "admin_role_permission_version",
}
"""Every table at the revision below the audit log; no later revision can change this list."""
SQLITE_TRIGGERS = {
    "audit_events_reject_id_reuse",
    "audit_events_reject_non_positive_id",
    "audit_events_guard_update",
    "audit_events_reject_delete",
}
POSTGRES_TRIGGERS = {
    "audit_events_guard_update",
    "audit_events_reject_delete",
    "audit_events_reject_truncate",
}
INDEXES = {
    "ix_audit_events_target_type": ["target_type", "target_id", "occurred_at"],
    "ix_audit_events_task_id": ["task_id", "occurred_at"],
    "ix_audit_events_occurred_at": ["occurred_at"],
    "ix_audit_events_pii_pending": ["occurred_at", "id"],
}
COLUMNS = [AuditEvent.__table__.c[name] for name in AuditEvent.__table__.c.keys()]


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def audit_engine(tmp_path_factory: pytest.TempPathFactory) -> AsyncIterator[AsyncEngine]:
    """Yield one engine at head with an empty audit table; reset and dispose it on exit."""
    engine = create_engine(make_test_database_settings(tmp_path_factory.mktemp("audit")))
    try:
        await reset_audit_schema(engine)
        yield engine
    finally:
        try:
            await reset_audit_schema(engine)
        finally:
            await engine.dispose()


def _row(**overrides: Any) -> dict[str, Any]:
    return {
        "actor_user_id": None,
        "actor_role": "system",
        "action": "sample.recorded",
        "task_id": None,
        "target_type": "sample",
        "target_id": uuid.uuid4().hex,
        "payload_summary": {"changes": {}, "details": {}},
        "request_id": None,
        "occurred_at": WHEN,
    } | overrides


async def _new_user(engine: AsyncEngine) -> uuid.UUID:
    user_id = uuid.uuid4()
    async with engine.begin() as conn:
        await conn.execute(
            insert(User),
            [
                {
                    "id": user_id,
                    "email": f"audit-{user_id.hex[:12]}@example.test",
                    "name": "Audit Example",
                    "role": "user",
                    "is_active": True,
                    "created_at": WHEN,
                    "updated_at": WHEN,
                }
            ],
        )
    return user_id


async def _insert(engine: AsyncEngine, row: dict[str, Any]) -> int:
    async with engine.begin() as conn:
        result = await conn.execute(insert(AuditEvent).returning(AuditEvent.id), [row])
        return int(result.scalar_one())


async def _read(engine: AsyncEngine, row_id: int) -> tuple[Any, ...]:
    async with engine.connect() as conn:
        found = await conn.execute(select(*COLUMNS).where(AuditEvent.id == row_id))
        return tuple(found.one())


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return int((await conn.execute(select(func.count()).select_from(AuditEvent))).scalar_one())


def _triggers(connection: Connection) -> set[str]:
    if connection.dialect.name == "sqlite":
        sql = "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_events'"
    else:
        sql = (
            "SELECT tgname FROM pg_trigger"
            " WHERE NOT tgisinternal AND tgrelid = to_regclass('audit_events')"
        )
    return set(connection.execute(text(sql)).scalars())


def _reject_function_count(connection: Connection) -> int:
    if connection.dialect.name == "sqlite":
        return 0
    sql = (
        "SELECT count(*) FROM pg_proc"
        " WHERE proname IN ('audit_events_reject_change', 'audit_events_guard_update')"
    )
    return int(connection.execute(text(sql)).scalar_one())


def _expected_triggers(engine: AsyncEngine) -> set[str]:
    return SQLITE_TRIGGERS if engine.dialect.name == "sqlite" else POSTGRES_TRIGGERS


def _structure(connection: Connection) -> dict[str, Any]:
    inspector = inspect(connection)
    context = MigrationContext.configure(connection, opts={"compare_type": True})
    return {
        "drift": list(compare_metadata(context, Base.metadata)),
        "pk": inspector.get_pk_constraint(TABLE),
        "fks": inspector.get_foreign_keys(TABLE),
        "checks": {ck["name"] for ck in inspector.get_check_constraints(TABLE)},
        "indexes": {ix["name"]: ix["column_names"] for ix in inspector.get_indexes(TABLE)},
        "nullable": {col["name"]: col["nullable"] for col in inspector.get_columns(TABLE)},
        "triggers": _triggers(connection),
        "functions": _reject_function_count(connection),
    }


async def test_head_has_an_empty_audit_table_with_one_foreign_key_to_users(
    audit_engine: AsyncEngine,
) -> None:
    await reset_audit_schema(audit_engine)

    async with audit_engine.connect() as conn:
        info = await conn.run_sync(_structure)

    assert await _count(audit_engine) == 0
    assert [
        (fk["name"], fk["constrained_columns"], fk["referred_table"], fk["referred_columns"])
        for fk in info["fks"]
    ] == [("fk_audit_events_actor_user_id_users", ["actor_user_id"], "users", ["id"])]
    assert info["fks"][0]["options"].get("ondelete") == "RESTRICT"
    assert not [fk for fk in info["fks"] if "task_id" in fk["constrained_columns"]]


async def test_the_constraint_and_index_names_match_the_model(audit_engine: AsyncEngine) -> None:
    async with audit_engine.connect() as conn:
        info = await conn.run_sync(_structure)

    assert info["drift"] == []
    assert info["pk"]["name"] == "pk_audit_events"
    assert info["pk"]["constrained_columns"] == ["id"]
    assert info["checks"] == {"ck_audit_events_actor_matches_role"}
    assert info["indexes"] == INDEXES
    assert info["nullable"] == {
        "id": False,
        "actor_user_id": True,
        "actor_role": False,
        "action": False,
        "task_id": True,
        "target_type": False,
        "target_id": False,
        "payload_summary": False,
        "pii_values": True,
        "request_id": True,
        "occurred_at": False,
    }
    assert info["triggers"] == _expected_triggers(audit_engine)


async def test_ids_increase_and_the_summary_reads_back_unchanged(
    audit_engine: AsyncEngine,
) -> None:
    nested = {
        "changes": {"name": {"before": "Old", "after": "New"}},
        "details": {"roles": ["user", "super_admin"], "nested": {"depth": [1, {"two": None}]}},
    }

    first = await _insert(audit_engine, _row())
    second = await _insert(audit_engine, _row(payload_summary=nested))

    async with audit_engine.connect() as conn:
        stored = (
            await conn.execute(
                select(AuditEvent.payload_summary, AuditEvent.occurred_at).where(
                    AuditEvent.id == second
                )
            )
        ).one()
    assert second > first
    assert stored.payload_summary == nested
    assert stored.occurred_at == WHEN
    assert stored.occurred_at.utcoffset() is not None
    assert stored.occurred_at.utcoffset().total_seconds() == 0


def _table_names(connection: Connection) -> set[str]:
    return set(inspect(connection).get_table_names())


async def _assert_a_new_row_is_protected(engine: AsyncEngine) -> None:
    """Write one row, then check that reusing its id, updating and deleting are rejected."""
    new_id = await _insert(engine, _row())
    kinds = ["upsert", "or-replace"] if engine.dialect.name == "sqlite" else ["upsert"]
    for kind in kinds:
        with pytest.raises(IntegrityError):
            await _reinsert(engine, new_id, kind)
    if engine.dialect.name == "sqlite":
        with pytest.raises(IntegrityError):
            await _insert(engine, _row(id=-1))
    with pytest.raises(IntegrityError):
        async with engine.begin() as conn:
            await conn.execute(update(AuditEvent).values(action="x"))
    with pytest.raises(IntegrityError):
        async with engine.begin() as conn:
            await conn.execute(delete(AuditEvent).where(AuditEvent.id == new_id))


async def test_downgrade_drops_only_the_audit_table_and_its_triggers(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    await _insert(audit_engine, _row(actor_user_id=user_id, actor_role="user"))
    async with audit_engine.connect() as conn:
        before = await conn.run_sync(_table_names)

    await run_alembic(audit_engine, "downgrade", AUDIT_PRIOR_REVISION)
    async with audit_engine.connect() as conn:
        down_tables = await conn.run_sync(_table_names)
        down_triggers = await conn.run_sync(_triggers)
        down_functions = await conn.run_sync(_reject_function_count)
        kept = (await conn.execute(select(User.id).where(User.id == user_id))).all()

    await run_alembic(audit_engine, "upgrade", "head")
    async with audit_engine.connect() as conn:
        up_tables = await conn.run_sync(_table_names)
        up_triggers = await conn.run_sync(_triggers)
    rows_after = await _count(audit_engine)
    await _assert_a_new_row_is_protected(audit_engine)

    assert down_tables == TABLES_BELOW
    assert down_triggers == set()
    assert down_functions == 0
    assert kept == [(user_id,)]
    assert up_tables == before
    assert up_triggers == _expected_triggers(audit_engine)
    assert rows_after == 0
    assert await _count(audit_engine) == 1


async def _orm_update(engine: AsyncEngine, row_id: int) -> None:
    async with async_sessionmaker(engine)() as session:
        event = await session.get(AuditEvent, row_id)
        assert event is not None
        event.action = "x"
        await session.flush()


async def _orm_delete(engine: AsyncEngine, row_id: int) -> None:
    async with async_sessionmaker(engine)() as session:
        event = await session.get(AuditEvent, row_id)
        assert event is not None
        await session.delete(event)
        await session.flush()


async def _core(engine: AsyncEngine, row_id: int, kind: str) -> None:
    statements = {
        "core-update": update(AuditEvent).where(AuditEvent.id == row_id).values(action="x"),
        "core-delete": delete(AuditEvent).where(AuditEvent.id == row_id),
        "raw-update": text("UPDATE audit_events SET action = 'x'"),
        "raw-delete": text("DELETE FROM audit_events"),
    }
    async with engine.begin() as conn:
        await conn.execute(statements[kind])


@pytest.mark.parametrize(
    "kind",
    ["orm-update", "orm-delete", "core-update", "core-delete", "raw-update", "raw-delete"],
)
async def test_a_written_row_cannot_be_changed_or_deleted(
    audit_engine: AsyncEngine, kind: str
) -> None:
    row_id = await _insert(audit_engine, _row())
    original = await _read(audit_engine, row_id)
    count = await _count(audit_engine)

    with pytest.raises(IntegrityError):
        if kind == "orm-update":
            await _orm_update(audit_engine, row_id)
        elif kind == "orm-delete":
            await _orm_delete(audit_engine, row_id)
        else:
            await _core(audit_engine, row_id, kind)

    assert await _read(audit_engine, row_id) == original
    assert await _count(audit_engine) == count


if TEST_DATABASE_URL is not None:
    # SQLite has no TRUNCATE, so a SQLite run does not collect this test at all.

    async def test_truncate_is_rejected_on_postgresql(audit_engine: AsyncEngine) -> None:
        await _insert(audit_engine, _row())
        count = await _count(audit_engine)

        with pytest.raises(IntegrityError):
            async with audit_engine.begin() as conn:
                await conn.execute(text("TRUNCATE audit_events"))

        assert await _count(audit_engine) == count
        assert count > 0


_REINSERT_SELECT = (
    " (id, actor_user_id, actor_role, action, task_id, target_type, target_id,"
    " payload_summary, pii_values, request_id, occurred_at)"
    " SELECT id, actor_user_id, actor_role, 'x', task_id, target_type, target_id,"
    " payload_summary, pii_values, request_id, occurred_at FROM audit_events WHERE id = :id"
)
_REINSERTS = {
    "plain": "INSERT INTO audit_events" + _REINSERT_SELECT,
    "upsert": "INSERT INTO audit_events" + _REINSERT_SELECT + " ON CONFLICT (id) DO UPDATE"
    " SET action = 'x'",
    "or-replace": "INSERT OR REPLACE INTO audit_events" + _REINSERT_SELECT,
    "replace": "REPLACE INTO audit_events" + _REINSERT_SELECT,
}


async def _reinsert(engine: AsyncEngine, row_id: int, kind: str) -> None:
    """Insert a copy of row ``row_id`` with the same ``id`` and a changed ``action``."""
    async with engine.begin() as conn:
        await conn.execute(text(_REINSERTS[kind]), {"id": row_id})


async def _assert_id_reuse_is_rejected(engine: AsyncEngine, kind: str) -> None:
    row_id = await _insert(engine, _row())
    original = await _read(engine, row_id)
    count = await _count(engine)

    with pytest.raises(IntegrityError):
        await _reinsert(engine, row_id, kind)

    assert await _read(engine, row_id) == original
    assert await _count(engine) == count
    assert await _insert(engine, _row()) > row_id


@pytest.mark.parametrize("kind", ["plain", "upsert"])
async def test_an_insert_that_reuses_an_existing_id_is_rejected(
    audit_engine: AsyncEngine, kind: str
) -> None:
    await _assert_id_reuse_is_rejected(audit_engine, kind)


if TEST_DATABASE_URL is None:
    # REPLACE is SQLite syntax, so a PostgreSQL run does not collect this test at all.

    @pytest.mark.parametrize("kind", ["or-replace", "replace"])
    async def test_a_replace_that_reuses_an_existing_id_is_rejected_on_sqlite(
        audit_engine: AsyncEngine, kind: str
    ) -> None:
        await _assert_id_reuse_is_rejected(audit_engine, kind)

    @pytest.mark.parametrize("row_id", [-1, 0])
    async def test_a_non_positive_id_is_rejected_on_sqlite(
        audit_engine: AsyncEngine, row_id: int
    ) -> None:
        count = await _count(audit_engine)

        with pytest.raises(IntegrityError):
            await _insert(audit_engine, _row(id=row_id))

        async with audit_engine.connect() as conn:
            left = (await conn.execute(select(AuditEvent.id).where(AuditEvent.id <= 0))).all()
        first = await _insert(audit_engine, _row())
        second = await _insert(audit_engine, _row())
        assert left == []
        assert await _count(audit_engine) == count + 2
        assert 0 < first < second


async def test_an_actor_that_does_not_match_its_role_is_rejected(
    audit_engine: AsyncEngine,
) -> None:
    user_id = await _new_user(audit_engine)
    count = await _count(audit_engine)

    for row in (
        _row(actor_user_id=None, actor_role="super_admin"),
        _row(actor_user_id=user_id, actor_role="system"),
    ):
        with pytest.raises(IntegrityError):
            await _insert(audit_engine, row)

    assert await _count(audit_engine) == count


async def test_an_actor_that_is_not_an_account_is_rejected(audit_engine: AsyncEngine) -> None:
    count = await _count(audit_engine)

    with pytest.raises(IntegrityError):
        await _insert(audit_engine, _row(actor_user_id=uuid.uuid4(), actor_role="user"))

    assert await _count(audit_engine) == count
