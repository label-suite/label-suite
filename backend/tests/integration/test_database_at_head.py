"""The database a test starts from is the one the migrations make (#1353).

Tests do not run the migrations themselves: a new SQLite file is a copy of one that was migrated
once, and a database that has been used is emptied. Both are compared here with a database that
was migrated from nothing: every table, key, trigger, function and comment, every row and the
revision. Only the time a seed was written differs.
"""

import uuid
from contextlib import AsyncExitStack
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic import command
from sqlalchemy import Table, delete, insert, select, update
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.audit import AuditEvent
from app.core.config import DatabaseSettings
from app.core.db import Base, create_engine
from app.modules.account.models.deletion_requests import UserDeletionRequest
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from tests.conftest import migrate_to_head, run_alembic
from tests.integration.annotation_work_rows import write_chain
from tests.integration.conftest import (
    CLEARED_MODELS,
    changed_matrix,
    reset_audit_schema,
)
from tests.support.database_state import database_state

pytestmark = pytest.mark.integration

WHEN = datetime(2026, 12, 23, tzinfo=UTC)
RECORD: dict[str, object] = {
    "actor_user_id": None,
    "actor_role": "system",
    "action": "account.deleted",
    "target_type": "user",
    "target_id": "target",
    "payload_summary": {},
    "occurred_at": WHEN,
}


def _is_time(column: str) -> bool:
    return column.endswith("_at")


def _file(stack: AsyncExitStack, path: Path) -> AsyncEngine:
    """Return an engine on the SQLite file ``path``, whatever ``TEST_DATABASE_URL`` says."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=path))
    stack.push_async_callback(engine.dispose)
    return engine


async def test_a_copied_file_is_the_database_the_migrations_make(tmp_path: Path) -> None:
    async with AsyncExitStack() as stack:
        copied = _file(stack, tmp_path / "copied.db")
        migrated = _file(stack, tmp_path / "migrated.db")

        await migrate_to_head(copied)
        await run_alembic(migrated, "upgrade", "head")

        found = await database_state(copied, without=_is_time)
        assert found == await database_state(migrated, without=_is_time)
        assert len(found[1]["admin_role_permission"]) == 62
        assert len(found[1]["alembic_version"]) == 1
        async with copied.connect() as conn:
            assert (await conn.exec_driver_sql("PRAGMA journal_mode")).scalar_one() == "wal"
            assert (await conn.exec_driver_sql("PRAGMA integrity_check")).scalar_one() == "ok"


async def test_a_new_file_needs_no_migration_and_shares_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with AsyncExitStack() as stack:
        await migrate_to_head(_file(stack, tmp_path / "first.db"))

        def no_migration(*_: object) -> None:
            pytest.fail("a new file must be copied, and one at head left as it is")

        monkeypatch.setattr(command, "upgrade", no_migration)
        second = _file(stack, tmp_path / "second.db")
        await migrate_to_head(second)
        async with second.begin() as conn:
            await conn.execute(insert(AuditEvent).values(RECORD))
        await migrate_to_head(second)
        third = _file(stack, tmp_path / "third.db")
        await migrate_to_head(third)

        async with second.connect() as conn:
            assert len((await conn.execute(select(AuditEvent.id))).all()) == 1
        async with third.connect() as conn:
            assert (await conn.execute(select(AuditEvent.id))).all() == []


async def test_a_file_below_head_is_migrated(tmp_path: Path) -> None:
    async with AsyncExitStack() as stack:
        behind = _file(stack, tmp_path / "behind.db")
        await run_alembic(behind, "upgrade", "head")
        head = await database_state(behind)
        await run_alembic(behind, "downgrade", "-1")
        assert await database_state(behind) != head

        await migrate_to_head(behind)

        assert await database_state(behind) == head


async def test_an_emptied_database_is_the_one_the_migrations_make(db_engine: AsyncEngine) -> None:
    await reset_audit_schema(db_engine)
    await write_chain(db_engine, "before-the-reset@example.test", dataset=True)
    async with db_engine.begin() as conn:
        await conn.execute(insert(AuditEvent).values(RECORD))
        await conn.execute(
            insert(UserDeletionRequest).values(user_id=uuid.uuid4(), requested_at=WHEN)
        )
    async with changed_matrix(db_engine), db_engine.begin() as conn:
        await conn.execute(update(AdminRolePermissionVersion).values(version=7))
        await conn.execute(delete(AdminRolePermission).where(AdminRolePermission.allowed))

    await reset_audit_schema(db_engine)

    emptied = await database_state(db_engine, without=_is_time)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    assert emptied == await database_state(db_engine, without=_is_time)


async def test_audit_record_numbers_start_at_one_again(db_engine: AsyncEngine) -> None:
    for _ in range(2):
        await reset_audit_schema(db_engine)
        async with db_engine.begin() as conn:
            await conn.execute(insert(AuditEvent).values(RECORD))
            assert (await conn.execute(select(AuditEvent.id))).scalars().all() == [1]
    await reset_audit_schema(db_engine)


def test_the_reset_leaves_out_no_table() -> None:
    """A new table must join the lists, or its rows stay for the next test on PostgreSQL."""
    cleared = {model.__tablename__ for model in CLEARED_MODELS}
    seeded = {model.__tablename__ for model in (AdminRolePermission, AdminRolePermissionVersion)}

    def goes_with_a_cleared_row(table: Table) -> bool:
        return any(
            key.ondelete == "CASCADE" and key.column.table.name in cleared
            for key in table.foreign_keys
        )

    left = {
        name
        for name, table in Base.metadata.tables.items()
        if name not in cleared | seeded and not goes_with_a_cleared_row(table)
    }

    assert left == set()
