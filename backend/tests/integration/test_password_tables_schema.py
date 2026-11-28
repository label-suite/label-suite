"""Integration tests for the password-link migration (reset-password design D11).

Covers spec ``database-migration``'s ADDED requirement for ``account_password_token``
and ``account_password_reset_request``: both tables exist after ``upgrade head`` with
no row, the link table has one foreign key to ``users`` and the request table none,
both carry the same constraint and index names on SQLite and PostgreSQL, the link
table rejects a duplicate token hash, a purpose other than ``reset`` / ``invite`` and
a second open link for one account, and downgrading to the registration-request
revision drops only these two tables.

The name check compares each tier against one fixed expected set, so a SQLite run and
a PostgreSQL run that both pass have identical name sets. PostgreSQL runs share one
database, so ``account_db`` empties every account table before and after each test.
"""

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import Connection, Inspector, func, insert, inspect, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import (
    AccountPasswordResetRequest,
    AccountPasswordToken,
    AccountRegistrationRequest,
    User,
)
from tests.conftest import run_alembic
from tests.integration.conftest import REGISTRATION_REVISION

pytestmark = pytest.mark.integration

LINK_TABLE = "account_password_token"
REQUEST_TABLE = "account_password_reset_request"
TABLES = {LINK_TABLE, REQUEST_TABLE}

EXPECTED_NAMES: dict[str, dict[str, set[str]]] = {
    LINK_TABLE: {
        "pk": {"pk_account_password_token"},
        "unique": {"uq_account_password_token_token_hash"},
        "check": {"ck_account_password_token_purpose_allowed"},
        "fk": {"fk_account_password_token_user_id_users"},
        "index": {
            "ix_account_password_token_user_id",
            "ix_account_password_token_user_id_open",
        },
    },
    REQUEST_TABLE: {
        "pk": {"pk_account_password_reset_request"},
        "unique": set(),
        "check": set(),
        "fk": set(),
        "index": {"ix_account_password_reset_request_email_created_at"},
    },
}


def _names(connection: Connection, table: str) -> dict[str, set[str]]:
    inspector: Inspector = inspect(connection)
    unique = {uc["name"] for uc in inspector.get_unique_constraints(table) if uc["name"]}
    return {
        "pk": {name} if (name := inspector.get_pk_constraint(table)["name"]) else set(),
        "unique": unique,
        "check": {ck["name"] for ck in inspector.get_check_constraints(table) if ck["name"]},
        "fk": {fk["name"] for fk in inspector.get_foreign_keys(table) if fk["name"]},
        "index": {
            ix["name"]
            for ix in inspector.get_indexes(table)
            if ix["name"] and ix["name"] not in unique
        },
    }


def _all_names(connection: Connection) -> dict[str, dict[str, set[str]]]:
    return {table: _names(connection, table) for table in TABLES}


def _foreign_keys(connection: Connection) -> dict[str, list[str]]:
    inspector: Inspector = inspect(connection)
    return {
        table: [fk["referred_table"] for fk in inspector.get_foreign_keys(table)]
        for table in TABLES
    }


def _tables(connection: Connection) -> set[str]:
    return set(inspect(connection).get_table_names())


async def _add_user(account_db: AsyncSession) -> uuid.UUID:
    now = datetime.now(UTC)
    user_id = uuid.uuid4()
    account_db.add(
        User(
            id=user_id,
            email=f"link-{user_id.hex[:12]}@example.test",
            name="Link Example",
            role="user",
            is_active=True,
            created_at=now,
            updated_at=now,
        )
    )
    await account_db.commit()
    return user_id


def _link(user_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    now = datetime.now(UTC)
    values: dict[str, Any] = {
        "id": uuid.uuid4(),
        "user_id": user_id,
        "purpose": "reset",
        "token_hash": secrets.token_hex(32),
        "expires_at": now + timedelta(minutes=30),
        "used_at": None,
        "invalidated_at": None,
        "created_at": now,
    }
    values.update(overrides)
    return values


async def _insert_link(engine: AsyncEngine, user_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    row = _link(user_id, **overrides)
    async with engine.begin() as conn:
        await conn.execute(insert(AccountPasswordToken), [row])
    return row


async def _insert_request(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.execute(
            insert(AccountPasswordResetRequest),
            [
                {
                    "id": uuid.uuid4(),
                    "email": "requester@example.test",
                    "created_at": datetime.now(UTC),
                }
            ],
        )


async def _count(engine: AsyncEngine, model: type[Any]) -> int:
    async with engine.connect() as conn:
        result = await conn.execute(select(func.count()).select_from(model))
        return int(result.scalar_one())


# --- spec database-migration: the password-link and reset-request tables ----------


async def test_head_has_both_tables_with_no_row(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    async with migrated_engine.connect() as conn:
        tables = await conn.run_sync(_tables)
        foreign_keys = await conn.run_sync(_foreign_keys)

    assert tables >= TABLES
    assert await _count(migrated_engine, AccountPasswordToken) == 0
    assert await _count(migrated_engine, AccountPasswordResetRequest) == 0
    assert foreign_keys == {LINK_TABLE: ["users"], REQUEST_TABLE: []}


async def test_constraint_and_index_names_match_the_shared_set(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    async with migrated_engine.connect() as conn:
        found = await conn.run_sync(_all_names)

    assert found == EXPECTED_NAMES


async def test_a_second_open_link_for_one_account_is_rejected(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    user_id = await _add_user(account_db)
    await _insert_link(migrated_engine, user_id)

    with pytest.raises(IntegrityError):
        await _insert_link(migrated_engine, user_id, purpose="invite")

    assert await _count(migrated_engine, AccountPasswordToken) == 1


async def test_a_new_link_is_accepted_once_the_open_one_is_invalidated(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    user_id = await _add_user(account_db)
    first = await _insert_link(migrated_engine, user_id)
    async with migrated_engine.begin() as conn:
        await conn.execute(
            update(AccountPasswordToken)
            .where(AccountPasswordToken.id == first["id"])
            .values(invalidated_at=datetime.now(UTC))
        )

    await _insert_link(migrated_engine, user_id)

    assert await _count(migrated_engine, AccountPasswordToken) == 2


async def test_a_used_link_does_not_block_a_new_one(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    user_id = await _add_user(account_db)
    await _insert_link(migrated_engine, user_id, used_at=datetime.now(UTC))

    await _insert_link(migrated_engine, user_id)

    assert await _count(migrated_engine, AccountPasswordToken) == 2


async def test_open_links_of_two_accounts_do_not_collide(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    await _insert_link(migrated_engine, await _add_user(account_db))
    await _insert_link(migrated_engine, await _add_user(account_db), purpose="invite")

    assert await _count(migrated_engine, AccountPasswordToken) == 2


async def test_a_duplicate_token_hash_is_rejected(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    first = await _insert_link(migrated_engine, await _add_user(account_db))
    other_user = await _add_user(account_db)

    with pytest.raises(IntegrityError):
        await _insert_link(migrated_engine, other_user, token_hash=first["token_hash"])

    assert await _count(migrated_engine, AccountPasswordToken) == 1


async def test_a_purpose_outside_reset_and_invite_is_rejected(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    user_id = await _add_user(account_db)

    with pytest.raises(IntegrityError):
        await _insert_link(migrated_engine, user_id, purpose="verify")

    assert await _count(migrated_engine, AccountPasswordToken) == 0


async def test_a_link_cannot_point_at_a_missing_account(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    with pytest.raises(IntegrityError):
        await _insert_link(migrated_engine, uuid.uuid4())

    assert await _count(migrated_engine, AccountPasswordToken) == 0


async def test_downgrade_to_registration_revision_drops_only_the_two_tables(
    migrated_engine: AsyncEngine, account_db: AsyncSession
) -> None:
    user_id = await _add_user(account_db)
    await _insert_link(migrated_engine, user_id)
    await _insert_request(migrated_engine)

    await run_alembic(migrated_engine, "downgrade", REGISTRATION_REVISION)
    try:
        async with migrated_engine.connect() as conn:
            downgraded = await conn.run_sync(_tables)
            users = list((await conn.execute(select(User.id))).scalars())
    finally:
        await run_alembic(migrated_engine, "upgrade", "head")
    async with migrated_engine.connect() as conn:
        upgraded = await conn.run_sync(_tables)

    assert not downgraded & TABLES
    assert {"users", AccountRegistrationRequest.__tablename__} <= downgraded
    assert users == [user_id]
    assert upgraded >= TABLES
    assert await _count(migrated_engine, AccountPasswordToken) == 0
    assert await _count(migrated_engine, AccountPasswordResetRequest) == 0
