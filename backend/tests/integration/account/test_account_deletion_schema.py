"""Integration tests for the account deletion revision (design D8).

Checks what the database itself enforces for account deletion: the unique index on
``users.anonymized_code`` allows any number of accounts without a code and rejects two
accounts with the same code; ``user_deletion_request`` is keyed by ``user_id`` and has no
foreign key. The revision sits on ``ca7b3831f63d``, and its up, down and up round trip
removes only the new column, index and table: ``account_session`` rows and the Seeder
protection triggers survive, because the downgrade drops the column natively instead of
rebuilding ``users``.

PostgreSQL runs share one database, so every test starts from ``downgrade base`` plus
``upgrade head`` and leaves the schema at an empty head.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, insert, inspect, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import Base
from app.modules.account.models import AccountSession, User, UserDeletionRequest
from tests.conftest import alembic_config, run_alembic

pytestmark = pytest.mark.integration

PRIOR_REVISION = "ca7b3831f63d"
REQUEST_TABLE = "user_deletion_request"
CODE_INDEX = "ix_users_anonymized_code"
WHEN = datetime(2026, 12, 7, 9, 0, tzinfo=UTC)


def _deletion_revision() -> str:
    script = ScriptDirectory.from_config(alembic_config())
    children = [
        revision.revision
        for revision in script.walk_revisions()
        if revision.down_revision == PRIOR_REVISION
    ]
    assert len(children) == 1
    return children[0]


@pytest.fixture
async def deletion_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _user(*, is_seeder: bool = False, **overrides: Any) -> dict[str, Any]:
    user_id = uuid.uuid4()
    return {
        "id": user_id,
        "email": f"deletion-{user_id.hex[:12]}@example.test",
        "name": "Deletion Example",
        "role": "super_admin" if is_seeder else "user",
        "is_active": True,
        "is_seeder": is_seeder,
        "created_at": WHEN,
        "updated_at": WHEN,
    } | overrides


def test_the_deletion_revision_sits_on_the_audit_pii_revision() -> None:
    script = ScriptDirectory.from_config(alembic_config())

    assert script.get_revision(_deletion_revision()).down_revision == PRIOR_REVISION


async def test_the_new_column_and_table_match_the_model(deletion_engine: AsyncEngine) -> None:
    def structure(connection: Connection) -> dict[str, Any]:
        context = MigrationContext.configure(connection, opts={"compare_type": True})
        inspector = inspect(connection)
        return {
            "drift": list(compare_metadata(context, Base.metadata)),
            "code": next(
                col for col in inspector.get_columns("users") if col["name"] == "anonymized_code"
            ),
            "code_index": [ix for ix in inspector.get_indexes("users") if ix["name"] == CODE_INDEX],
            "pk": inspector.get_pk_constraint(REQUEST_TABLE),
            "fks": inspector.get_foreign_keys(REQUEST_TABLE),
            "uniques": inspector.get_unique_constraints(REQUEST_TABLE),
            "indexes": inspector.get_indexes(REQUEST_TABLE),
            "nullable": {
                col["name"]: col["nullable"] for col in inspector.get_columns(REQUEST_TABLE)
            },
        }

    async with deletion_engine.connect() as conn:
        info = await conn.run_sync(structure)

    assert info["drift"] == []
    assert info["code"]["nullable"] is True
    assert info["code"]["default"] is None
    assert len(info["code_index"]) == 1
    assert info["code_index"][0]["unique"]
    assert info["code_index"][0]["column_names"] == ["anonymized_code"]
    assert info["pk"]["constrained_columns"] == ["user_id"]
    assert info["pk"]["name"] == "pk_user_deletion_request"
    assert info["fks"] == []
    assert info["uniques"] == []
    assert info["indexes"] == []
    assert info["nullable"] == {"user_id": False, "requested_at": False}
    assert UserDeletionRequest.__tablename__ == REQUEST_TABLE


async def test_many_accounts_may_have_no_code(deletion_engine: AsyncEngine) -> None:
    async with deletion_engine.begin() as conn:
        await conn.execute(insert(User), [_user(), _user(), _user(anonymized_code=None)])
        codes = (await conn.execute(select(User.anonymized_code))).scalars().all()

    assert codes == [None, None, None]


async def test_two_accounts_cannot_share_a_code(deletion_engine: AsyncEngine) -> None:
    async with deletion_engine.begin() as conn:
        await conn.execute(insert(User), [_user(anonymized_code="AB12CD")])

    with pytest.raises(IntegrityError):
        async with deletion_engine.begin() as conn:
            await conn.execute(insert(User), [_user(anonymized_code="AB12CD")])

    async with deletion_engine.connect() as conn:
        codes = (await conn.execute(select(User.anonymized_code))).scalars().all()
    assert codes == ["AB12CD"]


async def test_a_deletion_request_is_keyed_by_user_and_needs_no_account(
    deletion_engine: AsyncEngine,
) -> None:
    orphan = uuid.uuid4()
    async with deletion_engine.begin() as conn:
        await conn.execute(insert(UserDeletionRequest), [{"user_id": orphan, "requested_at": WHEN}])

    with pytest.raises(IntegrityError):
        async with deletion_engine.begin() as conn:
            await conn.execute(
                insert(UserDeletionRequest), [{"user_id": orphan, "requested_at": WHEN}]
            )

    async with deletion_engine.connect() as conn:
        rows = (await conn.execute(select(UserDeletionRequest.user_id))).scalars().all()
    assert rows == [orphan]


def _snapshot(connection: Connection) -> dict[str, Any]:
    inspector = inspect(connection)
    return {
        "tables": set(inspector.get_table_names()),
        "user_columns": {col["name"] for col in inspector.get_columns("users")},
        "user_indexes": {ix["name"] for ix in inspector.get_indexes("users")},
        "users": connection.execute(
            select(User.id, User.email, User.is_active, User.is_seeder).order_by(User.email)
        ).all(),
        "sessions": connection.execute(
            select(AccountSession.id, AccountSession.user_id, AccountSession.started_at)
        ).all(),
    }


async def _seed(engine: AsyncEngine) -> uuid.UUID:
    seeder = _user(is_seeder=True)
    async with engine.begin() as conn:
        await conn.execute(insert(User), [seeder, _user()])
        await conn.execute(
            insert(AccountSession),
            [
                {
                    "id": uuid.uuid4(),
                    "user_id": seeder["id"],
                    "started_at": WHEN,
                    "last_seen_at": WHEN,
                }
            ],
        )
    return uuid.UUID(str(seeder["id"]))


async def _deactivating_is_rejected(engine: AsyncEngine, user_id: uuid.UUID) -> bool:
    try:
        async with engine.begin() as conn:
            await conn.execute(update(User).where(User.id == user_id).values(is_active=False))
    except IntegrityError:
        return True
    return False


def _assert_round_trip(
    before: dict[str, Any],
    upgraded: dict[str, Any],
    downgraded: dict[str, Any],
    again: dict[str, Any],
) -> None:
    """Only the new column, index and table come and go; the rows stay as they were."""
    assert REQUEST_TABLE not in before["tables"]
    assert "anonymized_code" not in before["user_columns"]
    assert upgraded["tables"] == before["tables"] | {REQUEST_TABLE}
    assert upgraded["user_columns"] == before["user_columns"] | {"anonymized_code"}
    assert upgraded["user_indexes"] == before["user_indexes"] | {CODE_INDEX}
    assert downgraded["tables"] == before["tables"]
    assert downgraded["user_columns"] == before["user_columns"]
    assert downgraded["user_indexes"] == before["user_indexes"]
    assert again == upgraded
    for kept in (upgraded, downgraded, again):
        assert kept["users"] == before["users"]
        assert kept["sessions"] == before["sessions"]
        assert len(kept["sessions"]) == 1


async def test_up_down_up_keeps_sessions_and_seeder_triggers(db_engine: AsyncEngine) -> None:
    deletion_revision = _deletion_revision()
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", PRIOR_REVISION)
    try:
        seeder_id = await _seed(db_engine)
        async with db_engine.connect() as conn:
            before = await conn.run_sync(_snapshot)

        await run_alembic(db_engine, "upgrade", deletion_revision)
        async with db_engine.begin() as conn:
            await conn.execute(
                insert(UserDeletionRequest), [{"user_id": uuid.uuid4(), "requested_at": WHEN}]
            )
            upgraded = await conn.run_sync(_snapshot)

        await run_alembic(db_engine, "downgrade", PRIOR_REVISION)
        async with db_engine.connect() as conn:
            downgraded = await conn.run_sync(_snapshot)
        rejected_after_downgrade = await _deactivating_is_rejected(db_engine, seeder_id)

        await run_alembic(db_engine, "upgrade", deletion_revision)
        async with db_engine.connect() as conn:
            again = await conn.run_sync(_snapshot)
            requests = (await conn.execute(select(UserDeletionRequest.user_id))).all()
        rejected_after_upgrade = await _deactivating_is_rejected(db_engine, seeder_id)
    finally:
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")

    _assert_round_trip(before, upgraded, downgraded, again)
    assert requests == []
    assert rejected_after_downgrade
    assert rejected_after_upgrade
