"""Integration tests for the ``account_avatar_orphan_scan_cursor`` table (orphan sweep D3).

Checks the structure the model and the migration must agree on, what the database
itself rejects (each of the three CHECKs), that the revision sits on the avatar reclaim
revision as the only head, and that its up, down and up round trip drops and recreates
only this table while existing reclaim candidates stay untouched.

PostgreSQL runs share one database, so every test starts from ``downgrade base`` plus
``upgrade head`` and leaves the schema at an empty head.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, insert, inspect, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import Base
from app.modules.account.models import AccountAvatarReclaimCandidate, User
from app.modules.account.models.avatar_reclaims import AccountAvatarOrphanScanCursor
from tests.conftest import alembic_config, run_alembic

pytestmark = pytest.mark.integration

AVATAR_RECLAIM_REVISION = "6ce3b91e00c7"
CURSOR_TABLE = "account_avatar_orphan_scan_cursor"
STARTED = datetime(2026, 12, 3, 10, 0, tzinfo=UTC)
OBJECT_KEY = f"{'a' * 32}-{'b' * 32}"


def _cursor_revision() -> str:
    script = ScriptDirectory.from_config(alembic_config())
    children = [
        revision.revision
        for revision in script.walk_revisions()
        if revision.down_revision == AVATAR_RECLAIM_REVISION
    ]
    assert len(children) == 1
    return children[0]


@pytest.fixture
async def cursor_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _valid_row(**overrides: Any) -> dict[str, Any]:
    return {
        "scope": "profile-avatar",
        "owner_key": None,
        "object_key": None,
        "cycle_started_at": STARTED,
        "last_completed_at": None,
        "updated_at": STARTED,
    } | overrides


def test_the_cursor_revision_sits_on_the_reclaim_revision_and_is_the_only_head() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    cursor_revision = _cursor_revision()

    assert script.get_heads() == [cursor_revision]
    assert script.get_revision(cursor_revision).down_revision == AVATAR_RECLAIM_REVISION


async def test_the_cursor_table_matches_the_model(cursor_engine: AsyncEngine) -> None:
    def drift(connection: Connection) -> list[object]:
        context = MigrationContext.configure(connection, opts={"compare_type": True})
        return list(compare_metadata(context, Base.metadata))

    def structure(connection: Connection) -> dict[str, Any]:
        inspector = inspect(connection)
        return {
            "pk": inspector.get_pk_constraint(CURSOR_TABLE),
            "fks": inspector.get_foreign_keys(CURSOR_TABLE),
            "uniques": inspector.get_unique_constraints(CURSOR_TABLE),
            "checks": {ck["name"] for ck in inspector.get_check_constraints(CURSOR_TABLE)},
            "indexes": inspector.get_indexes(CURSOR_TABLE),
            "nullable": {
                col["name"]: col["nullable"] for col in inspector.get_columns(CURSOR_TABLE)
            },
        }

    async with cursor_engine.connect() as conn:
        found = await conn.run_sync(drift)
        info = await conn.run_sync(structure)

    assert found == []
    assert info["pk"]["constrained_columns"] == ["scope"]
    assert info["pk"]["name"] == "pk_account_avatar_orphan_scan_cursor"
    assert info["fks"] == []
    assert info["uniques"] == []
    assert info["indexes"] == []
    assert info["checks"] == {
        "ck_account_avatar_orphan_scan_cursor_scope_profile_avatar",
        "ck_account_avatar_orphan_scan_cursor_position_pair",
        "ck_account_avatar_orphan_scan_cursor_completed_after_started",
    }
    assert info["nullable"] == {
        "scope": False,
        "owner_key": True,
        "object_key": True,
        "cycle_started_at": False,
        "last_completed_at": True,
        "updated_at": False,
    }
    assert AccountAvatarOrphanScanCursor.__table__.name == CURSOR_TABLE


async def test_the_cursor_accepts_the_three_valid_states(cursor_engine: AsyncEngine) -> None:
    states = [
        _valid_row(),
        _valid_row(owner_key="a" * 32, object_key=OBJECT_KEY),
        _valid_row(last_completed_at=STARTED),
    ]
    for state in states:
        async with cursor_engine.begin() as conn:
            await conn.execute(insert(AccountAvatarOrphanScanCursor), [state])
            stored = (await conn.execute(select(AccountAvatarOrphanScanCursor.scope))).all()
            await conn.execute(AccountAvatarOrphanScanCursor.__table__.delete())

        assert stored == [("profile-avatar",)]


@pytest.mark.parametrize(
    "overrides",
    [
        pytest.param({"scope": "profile-avatars"}, id="scope-not-profile-avatar"),
        pytest.param({"owner_key": "a" * 32}, id="owner-without-object"),
        pytest.param({"object_key": OBJECT_KEY}, id="object-without-owner"),
        pytest.param(
            {"last_completed_at": STARTED - timedelta(microseconds=1)},
            id="completed-before-started",
        ),
    ],
)
async def test_each_check_rejects_its_violating_row(
    cursor_engine: AsyncEngine, overrides: dict[str, Any]
) -> None:
    with pytest.raises(IntegrityError):
        async with cursor_engine.begin() as conn:
            await conn.execute(insert(AccountAvatarOrphanScanCursor), [_valid_row(**overrides)])

    async with cursor_engine.connect() as conn:
        remaining = (await conn.execute(select(AccountAvatarOrphanScanCursor.scope))).all()
    assert remaining == []


async def test_scope_is_the_primary_key(cursor_engine: AsyncEngine) -> None:
    async with cursor_engine.begin() as conn:
        await conn.execute(insert(AccountAvatarOrphanScanCursor), [_valid_row()])

    with pytest.raises(IntegrityError):
        async with cursor_engine.begin() as conn:
            await conn.execute(insert(AccountAvatarOrphanScanCursor), [_valid_row()])


def _snapshot(connection: Connection) -> dict[str, Any]:
    candidates = connection.execute(
        select(
            AccountAvatarReclaimCandidate.user_id,
            AccountAvatarReclaimCandidate.object_key,
            AccountAvatarReclaimCandidate.detached_at,
            AccountAvatarReclaimCandidate.eligible_at,
        )
    ).all()
    inspector = inspect(connection)
    return {
        "tables": set(inspector.get_table_names()),
        "candidates": candidates,
        "candidate_columns": [
            c["name"] for c in inspector.get_columns(AccountAvatarReclaimCandidate.__tablename__)
        ],
    }


async def _seed_a_candidate(engine: AsyncEngine) -> dict[str, Any]:
    user_id = uuid.uuid4()
    user = {
        "id": user_id,
        "email": f"orphan-{user_id.hex[:12]}@example.test",
        "name": "Orphan Example",
        "role": "user",
        "is_active": True,
        "created_at": STARTED,
        "updated_at": STARTED,
    }
    candidate = {
        "user_id": user_id,
        "object_key": OBJECT_KEY,
        "detached_at": STARTED,
        "eligible_at": STARTED + timedelta(hours=24),
    }
    async with engine.begin() as conn:
        await conn.execute(insert(User), [user])
        await conn.execute(insert(AccountAvatarReclaimCandidate), [candidate])
        return await conn.run_sync(_snapshot)


async def test_cursor_revision_up_down_up_drops_only_its_table(db_engine: AsyncEngine) -> None:
    cursor_revision = _cursor_revision()
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", AVATAR_RECLAIM_REVISION)
    try:
        before = await _seed_a_candidate(db_engine)

        await run_alembic(db_engine, "upgrade", cursor_revision)
        async with db_engine.begin() as conn:
            await conn.execute(insert(AccountAvatarOrphanScanCursor), [_valid_row()])
            upgraded = await conn.run_sync(_snapshot)

        await run_alembic(db_engine, "downgrade", AVATAR_RECLAIM_REVISION)
        async with db_engine.connect() as conn:
            downgraded = await conn.run_sync(_snapshot)

        await run_alembic(db_engine, "upgrade", cursor_revision)
        async with db_engine.connect() as conn:
            again = await conn.run_sync(_snapshot)
            cursor_rows = (await conn.execute(select(AccountAvatarOrphanScanCursor.scope))).all()
    finally:
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")

    assert CURSOR_TABLE not in before["tables"]
    assert upgraded["tables"] == before["tables"] | {CURSOR_TABLE}
    assert downgraded["tables"] == before["tables"]
    assert again["tables"] == upgraded["tables"]
    assert cursor_rows == []
    for kept in (upgraded, downgraded, again):
        assert kept["candidates"] == before["candidates"]
        assert len(kept["candidates"]) == 1
        assert kept["candidate_columns"] == before["candidate_columns"]
