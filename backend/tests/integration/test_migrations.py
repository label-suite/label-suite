"""Integration tests for the Alembic environment and the baseline migration.

Covers spec ``database-migration``: upgrade, downgrade and upgrade again on the
selected test database, the baseline creating no business table, and migrations
reading the same database settings as the service.

PostgreSQL runs share one database, so every migration test starts with
``downgrade base`` and ends with ``upgrade head`` (design D9).
"""

import secrets
import sqlite3
import uuid
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import (
    Connection,
    Uuid,
    column,
    delete,
    func,
    insert,
    inspect,
    select,
    table,
    text,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import Base
from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountPasswordToken,
    AccountSession,
    User,
)
from tests.conftest import alembic_config, run_alembic

pytestmark = pytest.mark.integration

BASELINE_DOWN_REVISION = None
BASELINE_REVISION = "0dfb129ee036"
PRIOR_REVISION = "93afc46933b9"
PROFILE_REVISION = "31d64e7c8477"
EMAIL_CHANGE_REVISION = "4b4000eee523"
AVATAR_RECLAIM_REVISION = "6ce3b91e00c7"
AVATAR_ORPHAN_SCAN_REVISION = "01a3ae43a139"
AUDIT_REVISION = "bf7c320e6b58"
EMAIL_CHANGE_TABLE = "account_email_change_request"
AVATAR_RECLAIM_TABLE = "account_avatar_reclaim_candidate"
EMAIL_CHANGE_ROWS = table(EMAIL_CHANGE_TABLE)
PREFERENCE_TABLE = "account_notification_preference"
PREFS = table(PREFERENCE_TABLE)


def _script() -> ScriptDirectory:
    return ScriptDirectory.from_config(alembic_config())


def _version_rows(connection: Connection) -> list[str]:
    if not inspect(connection).has_table("alembic_version"):
        return []
    return list(connection.execute(text("SELECT version_num FROM alembic_version")).scalars())


def _table_names(connection: Connection) -> set[str]:
    return set(inspect(connection).get_table_names())


async def _versions(engine: AsyncEngine) -> list[str]:
    async with engine.connect() as conn:
        return await conn.run_sync(_version_rows)


def test_there_is_exactly_one_baseline_revision_with_no_parent() -> None:
    script = _script()
    bases = script.get_bases()

    assert bases == [BASELINE_REVISION]
    assert script.get_revision(bases[0]).down_revision is BASELINE_DOWN_REVISION


async def test_migrations_upgrade_downgrade_and_upgrade_again(db_engine: AsyncEngine) -> None:
    head = _script().get_current_head()
    await run_alembic(db_engine, "downgrade", "base")

    await run_alembic(db_engine, "upgrade", "head")
    assert await _versions(db_engine) == [head]

    await run_alembic(db_engine, "downgrade", "base")
    assert await _versions(db_engine) == []

    await run_alembic(db_engine, "upgrade", "head")
    assert await _versions(db_engine) == [head]


async def test_baseline_creates_no_business_table(db_engine: AsyncEngine) -> None:
    await run_alembic(db_engine, "downgrade", "base")

    await run_alembic(db_engine, "upgrade", BASELINE_REVISION)

    try:
        async with db_engine.connect() as conn:
            assert await conn.run_sync(_table_names) == {"alembic_version"}
    finally:
        await run_alembic(db_engine, "upgrade", "head")


async def test_downgrade_to_base_leaves_only_the_version_table(db_engine: AsyncEngine) -> None:
    await run_alembic(db_engine, "upgrade", "head")

    await run_alembic(db_engine, "downgrade", "base")

    try:
        async with db_engine.connect() as conn:
            assert await conn.run_sync(_table_names) == {"alembic_version"}
            assert await conn.run_sync(_version_rows) == []
    finally:
        await run_alembic(db_engine, "upgrade", "head")


async def test_migrated_engine_fixture_is_at_head(migrated_engine: AsyncEngine) -> None:
    assert await _versions(migrated_engine) == [_script().get_current_head()]


def test_migrations_use_the_service_database_settings(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    db_path = tmp_path / "m.db"
    monkeypatch.setenv("SQLITE_PATH", str(db_path))
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("CORS_ALLOWED_ORIGINS", raising=False)
    config = alembic_config()

    command.downgrade(config, "base")
    command.upgrade(config, "head")

    assert db_path.is_file()
    with closing(sqlite3.connect(db_path)) as conn:
        rows = conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()
    tables = {name for (name,) in rows}
    assert "alembic_version" in tables


# --- profile-settings revision: users.google_email and the preference table (P-D3) ------


def _profile_module_source() -> str:
    revision = _script().get_revision(PROFILE_REVISION)
    assert revision is not None
    return Path(str(revision.path)).read_text(encoding="utf-8")


# Reads that must work on a schema where the models no longer match (after a downgrade).
USERS_BASE = table("users", column("id", Uuid), column("email"), column("name"))
SESSIONS_BASE = table("account_session", column("user_id", Uuid))
LINKS_BASE = table("account_password_token", column("user_id", Uuid))


def _user_columns(connection: Connection) -> dict[str, dict[str, object]]:
    return {column["name"]: dict(column) for column in inspect(connection).get_columns("users")}


def _user_row_values(user_id: uuid.UUID, now: datetime) -> dict[str, object]:
    return {
        "id": user_id,
        "email": f"profile-{user_id.hex[:12]}@example.test",
        "name": "Profile Example",
        "role": "user",
        "is_active": True,
        "created_at": now,
        "updated_at": now,
    }


async def _seed_referencing_rows(engine: AsyncEngine, now: datetime) -> uuid.UUID:
    """Insert one user with a session and an open password link pointing at it."""
    user_id = uuid.uuid4()
    async with engine.begin() as conn:
        await conn.execute(insert(User), [_user_row_values(user_id, now)])
        await conn.execute(
            insert(AccountSession),
            [
                {
                    "id": uuid.uuid4(),
                    "user_id": user_id,
                    "started_at": now,
                    "last_seen_at": now,
                }
            ],
        )
        await conn.execute(
            insert(AccountPasswordToken),
            [
                {
                    "id": uuid.uuid4(),
                    "user_id": user_id,
                    "purpose": "reset",
                    "token_hash": secrets.token_hex(32),
                    "expires_at": now + timedelta(minutes=30),
                    "created_at": now,
                }
            ],
        )
    return user_id


def test_the_profile_revision_sits_on_the_password_revision() -> None:
    revision = _script().get_revision(PROFILE_REVISION)

    assert revision is not None
    assert revision.down_revision == PRIOR_REVISION


def test_the_profile_revision_does_not_rebuild_users_through_batch_mode() -> None:
    # SQLite would copy `users` into a new table; `account_session` restricts that and
    # the cascade would delete password links and preferences (design P-D3).
    assert "batch_alter_table(" not in _profile_module_source()


async def _snapshot(engine: AsyncEngine) -> dict[str, Any]:
    """Read the columns, tables and referencing rows without relying on the models."""
    async with engine.connect() as conn:
        return {
            "columns": set(await conn.run_sync(_user_columns)),
            "tables": await conn.run_sync(_table_names),
            "users": [tuple(r) for r in await conn.execute(select(USERS_BASE))],
            "sessions": [tuple(r) for r in await conn.execute(select(SESSIONS_BASE))],
            "links": [tuple(r) for r in await conn.execute(select(LINKS_BASE))],
        }


async def test_profile_revision_up_down_up_keeps_referencing_rows(
    db_engine: AsyncEngine,
) -> None:
    now = datetime.now(UTC)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", PRIOR_REVISION)
    user_id = await _seed_referencing_rows(db_engine, now)
    before = await _snapshot(db_engine)

    try:
        await run_alembic(db_engine, "upgrade", PROFILE_REVISION)
        upgraded = await _snapshot(db_engine)
        async with db_engine.begin() as conn:
            await conn.execute(
                update(User).where(User.id == user_id).values(google_email="linked@example.test")
            )
            await conn.execute(
                insert(AccountNotificationPreference),
                [
                    {
                        "user_id": user_id,
                        "event_key": "task_assigned",
                        "in_app_enabled": True,
                        "email_enabled": False,
                    }
                ],
            )

        await run_alembic(db_engine, "downgrade", PRIOR_REVISION)
        downgraded = await _snapshot(db_engine)

        await run_alembic(db_engine, "upgrade", "head")
        again = await _snapshot(db_engine)
        async with db_engine.connect() as conn:
            preferences = (await conn.execute(select(func.count()).select_from(PREFS))).scalar_one()
            emails = (await conn.execute(select(User.google_email))).all()
    finally:
        await run_alembic(db_engine, "upgrade", "head")

    assert upgraded["columns"] == before["columns"] | {"google_email"}
    assert PREFERENCE_TABLE in upgraded["tables"]
    assert downgraded["columns"] == before["columns"]
    assert PREFERENCE_TABLE not in downgraded["tables"]
    for kept in (downgraded, again):
        assert (
            kept["users"]
            == before["users"]
            == [(user_id, f"profile-{user_id.hex[:12]}@example.test", "Profile Example")]
        )
        assert kept["sessions"] == before["sessions"] == [(user_id,)]
        assert kept["links"] == before["links"] == [(user_id,)]
    assert preferences == 0
    assert emails == [(None,)]


async def test_profile_revision_matches_the_models(migrated_engine: AsyncEngine) -> None:
    def drift(connection: Connection) -> list[object]:
        context = MigrationContext.configure(connection, opts={"compare_type": True})
        return list(compare_metadata(context, Base.metadata))

    async with migrated_engine.connect() as conn:
        found = await conn.run_sync(drift)
        users = await conn.run_sync(_user_columns)
        inspector_data = await conn.run_sync(
            lambda c: (
                inspect(c).get_pk_constraint(PREFERENCE_TABLE),
                inspect(c).get_foreign_keys(PREFERENCE_TABLE),
                inspect(c).get_check_constraints(PREFERENCE_TABLE),
                {col["name"]: col for col in inspect(c).get_columns(PREFERENCE_TABLE)},
                inspect(c).get_indexes("users"),
            )
        )
    pk, fks, checks, columns, user_indexes = inspector_data

    assert found == []
    assert users["google_email"]["nullable"] is True
    assert not [ix for ix in user_indexes if "google_email" in ix["column_names"]]
    assert pk["constrained_columns"] == ["user_id", "event_key"]
    assert pk["name"] == "pk_account_notification_preference"
    assert [(fk["constrained_columns"], fk["referred_table"]) for fk in fks] == [
        (["user_id"], "users")
    ]
    assert fks[0]["name"] == "fk_account_notification_preference_user_id_users"
    assert fks[0]["options"].get("ondelete") == "CASCADE"
    assert checks == []
    assert {name: col["nullable"] for name, col in columns.items()} == {
        "user_id": False,
        "event_key": False,
        "in_app_enabled": False,
        "email_enabled": False,
    }
    assert all(col["default"] is None for col in columns.values())
    assert str(columns["event_key"]["type"]) == "VARCHAR(64)"
    assert str(users["google_email"]["type"]) == "VARCHAR(254)"


async def test_a_preference_row_needs_both_channels_and_an_existing_account(
    migrated_engine: AsyncEngine,
) -> None:
    now = datetime.now(UTC)
    user_id = uuid.uuid4()
    async with migrated_engine.begin() as conn:
        await conn.execute(insert(User), [_user_row_values(user_id, now)])
    try:
        with pytest.raises(IntegrityError):
            async with migrated_engine.begin() as conn:
                await conn.execute(
                    insert(AccountNotificationPreference),
                    [{"user_id": user_id, "event_key": "task_assigned", "in_app_enabled": True}],
                )
        with pytest.raises(IntegrityError):
            async with migrated_engine.begin() as conn:
                await conn.execute(
                    insert(AccountNotificationPreference),
                    [
                        {
                            "user_id": uuid.uuid4(),
                            "event_key": "task_assigned",
                            "in_app_enabled": True,
                            "email_enabled": True,
                        }
                    ],
                )
        row = {
            "user_id": user_id,
            "event_key": "task_assigned",
            "in_app_enabled": True,
            "email_enabled": True,
        }
        async with migrated_engine.begin() as conn:
            await conn.execute(insert(AccountNotificationPreference), [row])
        with pytest.raises(IntegrityError):
            async with migrated_engine.begin() as conn:
                await conn.execute(insert(AccountNotificationPreference), [row])
        async with migrated_engine.begin() as conn:
            await conn.execute(delete(User).where(User.id == user_id))
            left = (await conn.execute(select(func.count()).select_from(PREFS))).scalar_one()
        assert left == 0
    finally:
        async with migrated_engine.begin() as conn:
            await conn.execute(delete(User).where(User.id == user_id))


# --- email-change revision: account_email_change_request ------------------------------


def _email_change_module_source() -> str:
    revision = _script().get_revision(EMAIL_CHANGE_REVISION)
    assert revision is not None
    return Path(str(revision.path)).read_text(encoding="utf-8")


def test_the_email_change_revision_sits_on_the_profile_revision() -> None:
    revision = _script().get_revision(EMAIL_CHANGE_REVISION)

    assert revision is not None
    assert revision.down_revision == PROFILE_REVISION


def test_the_avatar_reclaim_revision_sits_on_the_email_change_revision() -> None:
    revision = _script().get_revision(AVATAR_RECLAIM_REVISION)

    assert revision is not None
    assert revision.down_revision == EMAIL_CHANGE_REVISION


def test_the_audit_revision_sits_on_the_orphan_scan_revision() -> None:
    revision = _script().get_revision(AUDIT_REVISION)

    assert revision is not None
    assert revision.down_revision == AVATAR_ORPHAN_SCAN_REVISION


def test_the_ceiling_data_fix_sits_on_the_task_group_revision_as_the_only_head() -> None:
    chain = {"62c090bfe99d": "c5917723a094", "c5917723a094": "504d4e0682a9"}

    assert _script().get_heads() == ["62c090bfe99d"]
    assert {r: getattr(_script().get_revision(r), "down_revision", None) for r in chain} == chain


async def test_avatar_reclaim_revision_up_down_up_is_reversible(
    db_engine: AsyncEngine,
) -> None:
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", EMAIL_CHANGE_REVISION)

    try:
        await run_alembic(db_engine, "upgrade", AVATAR_RECLAIM_REVISION)
        async with db_engine.connect() as conn:
            upgraded = await conn.run_sync(_table_names)

        await run_alembic(db_engine, "downgrade", EMAIL_CHANGE_REVISION)
        async with db_engine.connect() as conn:
            downgraded = await conn.run_sync(_table_names)

        await run_alembic(db_engine, "upgrade", AVATAR_RECLAIM_REVISION)
        async with db_engine.connect() as conn:
            upgraded_again = await conn.run_sync(_table_names)
    finally:
        await run_alembic(db_engine, "upgrade", "head")

    assert AVATAR_RECLAIM_TABLE in upgraded
    assert AVATAR_RECLAIM_TABLE not in downgraded
    assert upgraded_again == upgraded


def test_the_email_change_revision_does_not_touch_users() -> None:
    source = _email_change_module_source()

    assert "batch_alter_table(" not in source
    assert "drop_column(" not in source
    assert "add_column(" not in source


async def test_email_change_revision_up_down_up_keeps_existing_rows(
    db_engine: AsyncEngine,
) -> None:
    now = datetime.now(UTC)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", PROFILE_REVISION)
    user_id = await _seed_referencing_rows(db_engine, now)
    before = await _snapshot(db_engine)

    try:
        await run_alembic(db_engine, "upgrade", EMAIL_CHANGE_REVISION)
        upgraded = await _snapshot(db_engine)
        async with db_engine.begin() as conn:
            await conn.execute(
                insert(AccountEmailChangeRequest),
                [
                    {
                        "user_id": user_id,
                        "pending_email": "next@example.test",
                        "token_hash": secrets.token_hex(32),
                        "expires_at": now + timedelta(minutes=30),
                        "last_sent_at": now,
                    }
                ],
            )

        await run_alembic(db_engine, "downgrade", PROFILE_REVISION)
        downgraded = await _snapshot(db_engine)

        await run_alembic(db_engine, "upgrade", EMAIL_CHANGE_REVISION)
        again = await _snapshot(db_engine)
        async with db_engine.connect() as conn:
            pending = (
                await conn.execute(select(func.count()).select_from(EMAIL_CHANGE_ROWS))
            ).scalar_one()
    finally:
        await run_alembic(db_engine, "upgrade", "head")

    assert upgraded["tables"] == before["tables"] | {EMAIL_CHANGE_TABLE}
    assert downgraded["tables"] == before["tables"]
    assert upgraded["columns"] == downgraded["columns"] == again["columns"] == before["columns"]
    for kept in (upgraded, downgraded, again):
        assert kept["users"] == before["users"]
        assert len(kept["users"]) == 1
        assert kept["sessions"] == before["sessions"] == [(user_id,)]
        assert kept["links"] == before["links"] == [(user_id,)]
    assert pending == 0
