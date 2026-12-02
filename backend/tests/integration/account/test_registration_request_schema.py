"""Integration tests for the registration-request migration (self-register design D11).

Covers spec ``database-migration``'s ADDED requirement for
``account_registration_request``: the table exists after ``upgrade head`` with no row
and no foreign key, carries the same constraint and index names on SQLite and
PostgreSQL, rejects a duplicate token hash, a name outside 1 to 100 characters and a
second open request for one Email, and is the only table dropped when downgrading to
the admin-group revision.

The name check compares each tier against one fixed expected set, so a SQLite run and
a PostgreSQL run that both pass have identical name sets. PostgreSQL runs share one
database, so ``registration_db`` empties the table before and after each test.
"""

import secrets
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import Connection, Inspector, delete, func, insert, inspect, select, update
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import AccountRegistrationRequest, User
from tests.conftest import run_alembic
from tests.integration.conftest import ADMIN_REVISION

pytestmark = pytest.mark.integration

TABLE = "account_registration_request"
MATRIX_TABLES = {"admin_role_permission", "admin_role_permission_version"}

EXPECTED_NAMES: dict[str, set[str]] = {
    "pk": {"pk_account_registration_request"},
    "unique": {"uq_account_registration_request_token_hash"},
    "check": {"ck_account_registration_request_name_length"},
    "fk": set(),
    "index": {
        "ix_account_registration_request_email_created_at",
        "ix_account_registration_request_expires_at",
        "ix_account_registration_request_email_open",
    },
}


async def _clear(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(delete(AccountRegistrationRequest))


@pytest.fixture
async def registration_db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the migrated test engine with an empty registration-request table."""
    await _clear(migrated_engine)
    try:
        yield migrated_engine
    finally:
        await _clear(migrated_engine)


def _names(connection: Connection) -> dict[str, set[str]]:
    inspector: Inspector = inspect(connection)
    unique = {uc["name"] for uc in inspector.get_unique_constraints(TABLE) if uc["name"]}
    return {
        "pk": {name} if (name := inspector.get_pk_constraint(TABLE)["name"]) else set(),
        "unique": unique,
        "check": {ck["name"] for ck in inspector.get_check_constraints(TABLE) if ck["name"]},
        "fk": {fk["name"] for fk in inspector.get_foreign_keys(TABLE) if fk["name"]},
        "index": {
            ix["name"]
            for ix in inspector.get_indexes(TABLE)
            if ix["name"] and ix["name"] not in unique
        },
    }


def _tables(connection: Connection) -> set[str]:
    return set(inspect(connection).get_table_names())


def _tables_referring_to_registration(connection: Connection) -> set[str]:
    inspector: Inspector = inspect(connection)
    return {
        table
        for table in inspector.get_table_names()
        for fk in inspector.get_foreign_keys(table)
        if fk["referred_table"] == TABLE
    }


def _request(**overrides: Any) -> dict[str, Any]:
    now = datetime.now(UTC)
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "email": "applicant@example.test",
        "name": "Applicant Example",
        "hashed_password": "not-a-real-hash",
        "token_hash": secrets.token_hex(32),
        "expires_at": now + timedelta(minutes=30),
        "used_at": None,
        "invalidated_at": None,
        "created_at": now,
    }
    values.update(overrides)
    return values


async def _insert(engine: AsyncEngine, **overrides: Any) -> dict[str, Any]:
    row = _request(**overrides)
    async with engine.begin() as conn:
        await conn.execute(insert(AccountRegistrationRequest), [row])
    return row


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        result = await conn.execute(select(func.count()).select_from(AccountRegistrationRequest))
        return int(result.scalar_one())


# --- spec database-migration: the registration-request table --------------------


async def test_head_has_the_table_with_no_row_and_no_foreign_key(
    registration_db: AsyncEngine,
) -> None:
    async with registration_db.connect() as conn:
        tables = await conn.run_sync(_tables)
        names = await conn.run_sync(_names)
        referring = await conn.run_sync(_tables_referring_to_registration)

    assert TABLE in tables
    assert await _count(registration_db) == 0
    assert names["fk"] == set()
    assert referring == set()


async def test_constraint_and_index_names_match_the_shared_set(
    registration_db: AsyncEngine,
) -> None:
    async with registration_db.connect() as conn:
        found = await conn.run_sync(_names)

    assert found == EXPECTED_NAMES


async def test_a_second_open_request_for_one_email_is_rejected(
    registration_db: AsyncEngine,
) -> None:
    await _insert(registration_db)

    with pytest.raises(IntegrityError):
        await _insert(registration_db)

    assert await _count(registration_db) == 1


async def test_a_new_request_is_accepted_once_the_open_one_is_invalidated(
    registration_db: AsyncEngine,
) -> None:
    first = await _insert(registration_db)
    async with registration_db.begin() as conn:
        await conn.execute(
            update(AccountRegistrationRequest)
            .where(AccountRegistrationRequest.id == first["id"])
            .values(invalidated_at=datetime.now(UTC))
        )

    await _insert(registration_db)

    assert await _count(registration_db) == 2


async def test_a_used_request_does_not_block_a_new_one(registration_db: AsyncEngine) -> None:
    await _insert(registration_db, used_at=datetime.now(UTC))

    await _insert(registration_db)

    assert await _count(registration_db) == 2


async def test_a_duplicate_token_hash_is_rejected(registration_db: AsyncEngine) -> None:
    first = await _insert(registration_db)

    with pytest.raises(IntegrityError):
        await _insert(
            registration_db, email="someone-else@example.test", token_hash=first["token_hash"]
        )

    assert await _count(registration_db) == 1


@pytest.mark.parametrize("name", ["", "x" * 101], ids=["empty", "101-characters"])
async def test_a_name_outside_1_to_100_characters_is_rejected(
    registration_db: AsyncEngine, name: str
) -> None:
    # SQLite enforces the length through the CHECK (IntegrityError); PostgreSQL's
    # varchar(100) rejects a 101-character value before the CHECK runs, which asyncpg
    # reports as a plain DBAPIError. Both mean the database refused the write.
    with pytest.raises(DBAPIError):
        await _insert(registration_db, name=name)

    assert await _count(registration_db) == 0


@pytest.mark.parametrize("name", ["x", "x" * 100], ids=["1-character", "100-characters"])
async def test_a_name_of_1_to_100_characters_is_accepted(
    registration_db: AsyncEngine, name: str
) -> None:
    await _insert(registration_db, name=name)

    assert await _count(registration_db) == 1


async def test_downgrade_to_admin_revision_drops_only_the_registration_table(
    registration_db: AsyncEngine, account_db: AsyncSession
) -> None:
    now = datetime.now(UTC)
    user_id = uuid.uuid4()
    account_db.add(
        User(
            id=user_id,
            email="registration-downgrade@example.test",
            name="Registration Example",
            role="user",
            is_active=True,
            created_at=now,
            updated_at=now,
        )
    )
    await account_db.commit()
    await _insert(registration_db)

    await run_alembic(registration_db, "downgrade", ADMIN_REVISION)
    try:
        async with registration_db.connect() as conn:
            downgraded = await conn.run_sync(_tables)
            users = list((await conn.execute(select(User.id))).scalars())
    finally:
        await run_alembic(registration_db, "upgrade", "head")
    async with registration_db.connect() as conn:
        upgraded = await conn.run_sync(_tables)

    assert TABLE not in downgraded
    assert {"users", *MATRIX_TABLES} <= downgraded
    assert users == [user_id]
    assert TABLE in upgraded
    assert await _count(registration_db) == 0
