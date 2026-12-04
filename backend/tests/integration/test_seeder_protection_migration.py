"""Integration tests for the revision that adds the Seeder protection triggers (design D5).

Checks where the revision sits in the history, and that upgrade, downgrade and upgrade
again add, remove and add back exactly its triggers (and, on PostgreSQL, its function)
while the account rows stay as they were. PostgreSQL runs share one database, so the
round trip starts from ``downgrade base`` and ends with ``downgrade base`` and
``upgrade head``, which also removes the Seeder row it wrote.
"""

import uuid
from datetime import UTC, datetime

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, insert, select, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.account.models import User
from tests.conftest import alembic_config, run_alembic

pytestmark = pytest.mark.integration

SEEDER_REVISION = "5621efad6f67"
AUDIT_REVISION = "bf7c320e6b58"
SQLITE_TRIGGERS = {
    "users_protect_seeder_update",
    "users_reject_seeder_flag_change",
    "users_protect_seeder_delete",
    "users_protect_seeder_replace",
}
POSTGRES_TRIGGERS = {"users_protect_seeder"}
WHEN = datetime(2026, 12, 4, 9, 0, tzinfo=UTC)


def _triggers(connection: Connection) -> set[str]:
    if connection.dialect.name == "sqlite":
        sql = "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'users'"
    else:
        sql = (
            "SELECT tgname FROM pg_trigger"
            " WHERE NOT tgisinternal AND tgrelid = to_regclass('users')"
        )
    return set(connection.execute(text(sql)).scalars())


def _functions(connection: Connection) -> int:
    if connection.dialect.name == "sqlite":
        return 0
    sql = "SELECT count(*) FROM pg_proc WHERE proname = 'users_protect_seeder_change'"
    return int(connection.execute(text(sql)).scalar_one())


async def _state(engine: AsyncEngine) -> tuple[set[str], int, list[tuple[object, ...]]]:
    async with engine.connect() as conn:
        triggers = await conn.run_sync(_triggers)
        functions = await conn.run_sync(_functions)
        rows = (await conn.execute(select(User.id, User.role, User.is_seeder))).all()
    return triggers, functions, [tuple(row) for row in rows]


def test_the_seeder_revision_sits_on_the_audit_revision_and_is_the_only_head() -> None:
    script = ScriptDirectory.from_config(alembic_config())

    assert script.get_heads() == [SEEDER_REVISION]
    revision = script.get_revision(SEEDER_REVISION)
    assert revision is not None
    assert revision.down_revision == AUDIT_REVISION


async def test_seeder_revision_up_down_up_adds_and_removes_only_its_triggers(
    db_engine: AsyncEngine,
) -> None:
    expected = SQLITE_TRIGGERS if db_engine.dialect.name == "sqlite" else POSTGRES_TRIGGERS
    expected_functions = 0 if db_engine.dialect.name == "sqlite" else 1
    seeder_id = uuid.uuid4()
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", AUDIT_REVISION)
    async with db_engine.begin() as conn:
        await conn.execute(
            insert(User),
            [
                {
                    "id": seeder_id,
                    "email": "seeder@example.test",
                    "name": "Seeder",
                    "role": "super_admin",
                    "is_active": True,
                    "is_seeder": True,
                    "created_at": WHEN,
                    "updated_at": WHEN,
                }
            ],
        )

    try:
        before = await _state(db_engine)
        await run_alembic(db_engine, "upgrade", SEEDER_REVISION)
        upgraded = await _state(db_engine)
        await run_alembic(db_engine, "downgrade", AUDIT_REVISION)
        downgraded = await _state(db_engine)
        await run_alembic(db_engine, "upgrade", SEEDER_REVISION)
        again = await _state(db_engine)
    finally:
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")

    seeder_row = [(seeder_id, "super_admin", True)]
    assert before == (set(), 0, seeder_row)
    assert upgraded == (expected, expected_functions, seeder_row)
    assert downgraded == before
    assert again == upgraded
