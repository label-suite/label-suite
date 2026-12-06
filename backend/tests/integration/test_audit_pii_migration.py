"""Integration tests for the revision that moves audit personal data into ``pii_values``.

Covers the database half of spec ``audit-log`` "既有紀錄升級後同樣受保留期管理" (both
Scenarios): rows written before the revision take the new shape on upgrade, can then
be cleared, and read back as the same JSON after a downgrade, where the old
reject-every-update protection is back. The daily clearing itself is tested in
``test_audit_retention.py``. Every test runs on SQLite and on PostgreSQL.

Rows are written at the revision below, where the application model no longer matches
the table, so these tests read and write through a lightweight ``table()``. Audit rows
cannot be deleted, so every test starts and ends with ``reset_audit_schema``.
"""

import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import pytest
from alembic import command
from sqlalchemy import (
    JSON,
    Connection,
    DateTime,
    String,
    Uuid,
    column,
    insert,
    inspect,
    null,
    select,
    table,
    text,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import TEST_DATABASE_URL, alembic_config, run_alembic
from tests.integration.conftest import reset_audit_schema

pytestmark = pytest.mark.integration

SEEDER_REVISION = "5621efad6f67"
PII_REVISION = "ca7b3831f63d"
WHEN = datetime(2026, 12, 4, 9, 0, tzinfo=UTC)

OLD_EVENTS = table(
    "audit_events",
    column("id"),
    column("actor_user_id", Uuid),
    column("actor_role", String),
    column("action", String),
    column("target_type", String),
    column("target_id", String),
    column("payload_summary", JSON),
    column("occurred_at", DateTime(timezone=True)),
)
EVENTS = table(
    "audit_events",
    column("id"),
    column("action", String),
    column("payload_summary", JSON),
    column("pii_values", JSON(none_as_null=True)),
)

CREATED = {
    "changes": {
        "delivery": {"from": None, "to": "sent"},
        "email": {"from": None, "to": "amy@example.com"},
        "is_active": {"from": None, "to": True},
        "name": {"from": None, "to": "Amy"},
        "role": {"from": None, "to": "user"},
    },
    "details": {},
}
UPDATED = {
    "changes": {
        "email": {"from": "amy@example.com", "to": "amy.chen@example.com"},
        "name": {"from": "Amy", "to": "Amy Chen"},
    },
    "details": {},
}
DEACTIVATED = {"changes": {"is_active": {"from": True, "to": False}}, "details": {}}
UPDATED_SUMMARY = {
    "changes": {"email": {"from": None, "to": None}, "name": {"from": None, "to": None}},
    "details": {},
    "pii": {"changes": {"email": ["from", "to"], "name": ["from", "to"]}, "details": []},
}
UPDATED_VALUES = {
    "changes": {
        "email": {"from": "amy@example.com", "to": "amy.chen@example.com"},
        "name": {"from": "Amy", "to": "Amy Chen"},
    },
    "details": {},
}
SQLITE_TRIGGERS = {
    "audit_events_reject_id_reuse",
    "audit_events_reject_non_positive_id",
    "audit_events_guard_update",
    "audit_events_reject_delete",
}


@pytest.fixture
async def old_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test engine at the revision below, with an empty audit table."""
    await reset_audit_schema(db_engine)
    try:
        await run_alembic(db_engine, "downgrade", SEEDER_REVISION)
        yield db_engine
    finally:
        await reset_audit_schema(db_engine)


async def _write_old(engine: AsyncEngine, action: str, summary: dict[str, Any]) -> int:
    async with engine.begin() as conn:
        result = await conn.execute(
            insert(OLD_EVENTS).returning(OLD_EVENTS.c.id),
            [
                {
                    "actor_user_id": None,
                    "actor_role": "system",
                    "action": action,
                    "target_type": "user",
                    "target_id": uuid.uuid4().hex,
                    "payload_summary": summary,
                    "occurred_at": WHEN,
                }
            ],
        )
        return int(result.scalar_one())


async def _read_new(engine: AsyncEngine, row_id: int) -> tuple[Any, Any]:
    async with engine.connect() as conn:
        row = (
            await conn.execute(
                select(EVENTS.c.payload_summary, EVENTS.c.pii_values).where(EVENTS.c.id == row_id)
            )
        ).one()
    return row.payload_summary, row.pii_values


async def _read_old(engine: AsyncEngine, row_id: int) -> Any:
    async with engine.connect() as conn:
        found = select(OLD_EVENTS.c.payload_summary).where(OLD_EVENTS.c.id == row_id)
        return (await conn.execute(found)).scalar_one()


def _columns(connection: Connection) -> set[str]:
    return {col["name"] for col in inspect(connection).get_columns("audit_events")}


async def _clear(engine: AsyncEngine, row_id: int) -> None:
    async with engine.begin() as conn:
        await conn.execute(EVENTS.update().where(EVENTS.c.id == row_id).values(pii_values=null()))


async def test_upgrade_moves_the_personal_data_of_existing_rows(old_engine: AsyncEngine) -> None:
    created = await _write_old(old_engine, "user.created", CREATED)
    updated = await _write_old(old_engine, "user.updated", UPDATED)
    deactivated = await _write_old(old_engine, "user.deactivated", DEACTIVATED)

    await run_alembic(old_engine, "upgrade", "head")

    assert await _read_new(old_engine, updated) == (
        {
            "changes": {
                "email": {"from": None, "to": None},
                "name": {"from": None, "to": None},
            },
            "details": {},
            "pii": {"changes": {"email": ["from", "to"], "name": ["from", "to"]}, "details": []},
        },
        {
            "changes": {
                "email": {"from": "amy@example.com", "to": "amy.chen@example.com"},
                "name": {"from": "Amy", "to": "Amy Chen"},
            },
            "details": {},
        },
    )
    created_summary, created_values = await _read_new(old_engine, created)
    assert created_summary["changes"]["email"] == {"from": None, "to": None}
    assert created_summary["changes"]["name"] == {"from": None, "to": None}
    for kept in ("delivery", "is_active", "role"):
        assert created_summary["changes"][kept] == CREATED["changes"][kept]
    assert created_summary["pii"] == {
        "changes": {"email": ["to"], "name": ["to"]},
        "details": [],
    }
    assert created_values == {
        "changes": {"email": {"to": "amy@example.com"}, "name": {"to": "Amy"}},
        "details": {},
    }
    assert await _read_new(old_engine, deactivated) == (DEACTIVATED, None)


async def test_an_upgraded_row_can_have_its_personal_data_cleared(
    old_engine: AsyncEngine,
) -> None:
    updated = await _write_old(old_engine, "user.updated", UPDATED)
    await run_alembic(old_engine, "upgrade", "head")
    summary, _ = await _read_new(old_engine, updated)

    await _clear(old_engine, updated)

    assert await _read_new(old_engine, updated) == (summary, None)


async def test_upgrade_then_downgrade_restores_the_original_json(
    old_engine: AsyncEngine,
) -> None:
    rows = {
        await _write_old(old_engine, "user.created", CREATED): CREATED,
        await _write_old(old_engine, "user.updated", UPDATED): UPDATED,
        await _write_old(old_engine, "user.deactivated", DEACTIVATED): DEACTIVATED,
    }

    await run_alembic(old_engine, "upgrade", "head")
    await run_alembic(old_engine, "downgrade", SEEDER_REVISION)

    for row_id, original in rows.items():
        assert await _read_old(old_engine, row_id) == original
    async with old_engine.connect() as conn:
        assert "pii_values" not in await conn.run_sync(_columns)
    first = next(iter(rows))
    for statement in (
        "UPDATE audit_events SET action = 'x' WHERE id = :id",
        "DELETE FROM audit_events WHERE id = :id",
    ):
        with pytest.raises(IntegrityError):
            async with old_engine.begin() as conn:
                await conn.execute(text(statement).bindparams(id=first))
    for row_id, original in rows.items():
        assert await _read_old(old_engine, row_id) == original


async def test_a_value_cleared_after_the_upgrade_stays_null_after_a_downgrade(
    old_engine: AsyncEngine,
) -> None:
    updated = await _write_old(old_engine, "user.updated", UPDATED)
    await run_alembic(old_engine, "upgrade", "head")
    await _clear(old_engine, updated)

    await run_alembic(old_engine, "downgrade", SEEDER_REVISION)

    assert await _read_old(old_engine, updated) == {
        "changes": {"email": {"from": None, "to": None}, "name": {"from": None, "to": None}},
        "details": {},
    }


def _stamp(connection: Connection, revision: str) -> None:
    command.stamp(alembic_config(connection), revision)


async def test_running_the_revision_again_changes_nothing(old_engine: AsyncEngine) -> None:
    updated = await _write_old(old_engine, "user.updated", UPDATED)
    await run_alembic(old_engine, "upgrade", PII_REVISION)
    upgraded = await _read_new(old_engine, updated)

    async with old_engine.begin() as conn:
        await conn.run_sync(_stamp, SEEDER_REVISION)
    await run_alembic(old_engine, "upgrade", PII_REVISION)

    assert await _read_new(old_engine, updated) == upgraded
    await _clear(old_engine, updated)
    assert (await _read_new(old_engine, updated))[1] is None


def _sqlite_triggers(connection: Connection) -> set[str]:
    sql = "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_events'"
    return set(connection.execute(text(sql)).scalars())


def _indexes(connection: Connection) -> dict[str, list[str | None]]:
    indexes = inspect(connection).get_indexes("audit_events")
    return {ix["name"]: ix["column_names"] for ix in indexes}


def _version(connection: Connection) -> str:
    return str(connection.execute(text("SELECT version_num FROM alembic_version")).scalar_one())


if TEST_DATABASE_URL is None:
    # PostgreSQL runs the revision in one transaction, so a part-way state cannot exist
    # there and a PostgreSQL run does not collect this test at all.

    async def test_a_sqlite_upgrade_that_stopped_part_way_finishes_when_run_again(
        old_engine: AsyncEngine,
    ) -> None:
        moved = await _write_old(old_engine, "user.updated", UPDATED)
        pending = await _write_old(old_engine, "user.updated", UPDATED)
        created = await _write_old(old_engine, "user.created", CREATED)
        # The state a run of this revision leaves when it fails mid data move on SQLite,
        # where DDL commits early: old update trigger gone, column added, one row moved,
        # no index, no guard trigger, and the version row still at the revision below.
        async with old_engine.begin() as conn:
            await conn.execute(text("DROP TRIGGER audit_events_reject_update"))
            await conn.execute(text("ALTER TABLE audit_events ADD COLUMN pii_values JSON"))
            await conn.execute(
                text(
                    "UPDATE audit_events SET payload_summary = :summary, pii_values = :pii_values"
                    " WHERE id = :id"
                ).bindparams(
                    summary=json.dumps(UPDATED_SUMMARY),
                    pii_values=json.dumps(UPDATED_VALUES),
                    id=moved,
                )
            )
        async with old_engine.connect() as conn:
            assert await conn.run_sync(_version) == SEEDER_REVISION
            assert "ix_audit_events_pii_pending" not in await conn.run_sync(_indexes)
            assert "audit_events_guard_update" not in await conn.run_sync(_sqlite_triggers)

        await run_alembic(old_engine, "upgrade", "head")

        assert await _read_new(old_engine, moved) == (UPDATED_SUMMARY, UPDATED_VALUES)
        assert await _read_new(old_engine, pending) == (UPDATED_SUMMARY, UPDATED_VALUES)
        created_summary, created_values = await _read_new(old_engine, created)
        assert created_summary["changes"]["email"] == {"from": None, "to": None}
        assert created_summary["changes"]["name"] == {"from": None, "to": None}
        assert created_values == {
            "changes": {"email": {"to": "amy@example.com"}, "name": {"to": "Amy"}},
            "details": {},
        }
        async with old_engine.connect() as conn:
            assert await conn.run_sync(_version) != SEEDER_REVISION
            assert (await conn.run_sync(_indexes))["ix_audit_events_pii_pending"] == [
                "occurred_at",
                "id",
            ]
            assert await conn.run_sync(_sqlite_triggers) == SQLITE_TRIGGERS
        with pytest.raises(IntegrityError):
            async with old_engine.begin() as conn:
                await conn.execute(
                    text("UPDATE audit_events SET action = 'x' WHERE id = :id").bindparams(id=moved)
                )
        with pytest.raises(IntegrityError):
            async with old_engine.begin() as conn:
                await conn.execute(
                    text("DELETE FROM audit_events WHERE id = :id").bindparams(id=moved)
                )
        await _clear(old_engine, moved)
        assert await _read_new(old_engine, moved) == (UPDATED_SUMMARY, None)
