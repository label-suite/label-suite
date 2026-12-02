"""Integration tests for the ``account_email_change_request`` table (email-change D1).

The revision's up, down and up round trip lives in ``test_migrations.py``. This file
checks the structure the models and the migration must agree on, and what the database
itself rejects: a missing account, a second pending change for one account and a reused
token hash. PostgreSQL runs share one database, so every test cleans up its own rows.
"""

import secrets
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Connection, delete, func, insert, inspect, select, table
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import Base
from app.modules.account.models import AccountEmailChangeRequest, User

pytestmark = pytest.mark.integration

EMAIL_CHANGE_TABLE = "account_email_change_request"
EMAIL_CHANGE_ROWS = table(EMAIL_CHANGE_TABLE)


def _user_row_values(user_id: uuid.UUID, now: datetime) -> dict[str, object]:
    return {
        "id": user_id,
        "email": f"change-{user_id.hex[:12]}@example.test",
        "name": "Change Example",
        "role": "user",
        "is_active": True,
        "created_at": now,
        "updated_at": now,
    }


async def test_email_change_revision_matches_the_models(migrated_engine: AsyncEngine) -> None:
    def drift(connection: Connection) -> list[object]:
        context = MigrationContext.configure(connection, opts={"compare_type": True})
        return list(compare_metadata(context, Base.metadata))

    def structure(connection: Connection) -> dict[str, Any]:
        inspector = inspect(connection)
        return {
            "pk": inspector.get_pk_constraint(EMAIL_CHANGE_TABLE),
            "fks": inspector.get_foreign_keys(EMAIL_CHANGE_TABLE),
            "uniques": inspector.get_unique_constraints(EMAIL_CHANGE_TABLE),
            "checks": inspector.get_check_constraints(EMAIL_CHANGE_TABLE),
            "indexes": inspector.get_indexes(EMAIL_CHANGE_TABLE),
            "columns": {c["name"]: c for c in inspector.get_columns(EMAIL_CHANGE_TABLE)},
        }

    async with migrated_engine.connect() as conn:
        found = await conn.run_sync(drift)
        info = await conn.run_sync(structure)

    assert found == []
    assert info["pk"]["constrained_columns"] == ["user_id"]
    assert info["pk"]["name"] == "pk_account_email_change_request"
    assert [(fk["constrained_columns"], fk["referred_table"]) for fk in info["fks"]] == [
        (["user_id"], "users")
    ]
    assert info["fks"][0]["name"] == "fk_account_email_change_request_user_id_users"
    assert info["fks"][0]["options"].get("ondelete") == "CASCADE"
    assert [(u["name"], u["column_names"]) for u in info["uniques"]] == [
        ("uq_account_email_change_request_token_hash", ["token_hash"])
    ]
    assert info["checks"] == []
    # PostgreSQL also lists the index behind the unique constraint; leave it out.
    assert [
        (i["name"], i["column_names"], bool(i["unique"]))
        for i in info["indexes"]
        if i["name"] != "uq_account_email_change_request_token_hash"
    ] == [("ix_account_email_change_request_expires_at", ["expires_at"], False)]
    assert {name: col["nullable"] for name, col in info["columns"].items()} == {
        "user_id": False,
        "pending_email": False,
        "token_hash": False,
        "expires_at": False,
        "last_sent_at": False,
    }
    assert all(col["default"] is None for col in info["columns"].values())
    assert str(info["columns"]["pending_email"]["type"]) == "VARCHAR(254)"
    assert str(info["columns"]["token_hash"]["type"]).startswith(("CHAR(64)", "VARCHAR(64)"))


async def test_a_pending_change_needs_an_account_and_a_distinct_token_and_goes_with_it(
    migrated_engine: AsyncEngine,
) -> None:
    now = datetime.now(UTC)
    first, second = uuid.uuid4(), uuid.uuid4()
    token = secrets.token_hex(32)

    def row(
        user_id: uuid.UUID, token_hash: str, email: str = "next@example.test"
    ) -> dict[str, Any]:
        return {
            "user_id": user_id,
            "pending_email": email,
            "token_hash": token_hash,
            "expires_at": now + timedelta(minutes=30),
            "last_sent_at": now,
        }

    async with migrated_engine.begin() as conn:
        await conn.execute(
            insert(User), [_user_row_values(first, now), _user_row_values(second, now)]
        )
    try:
        with pytest.raises(IntegrityError):
            async with migrated_engine.begin() as conn:
                await conn.execute(insert(AccountEmailChangeRequest), [row(uuid.uuid4(), token)])
        async with migrated_engine.begin() as conn:
            await conn.execute(insert(AccountEmailChangeRequest), [row(first, token)])
        with pytest.raises(IntegrityError):  # one pending change per account
            async with migrated_engine.begin() as conn:
                await conn.execute(
                    insert(AccountEmailChangeRequest), [row(first, secrets.token_hex(32))]
                )
        with pytest.raises(IntegrityError):  # token hash is unique
            async with migrated_engine.begin() as conn:
                await conn.execute(insert(AccountEmailChangeRequest), [row(second, token)])
        async with migrated_engine.begin() as conn:  # same pending Email on two accounts is fine
            await conn.execute(
                insert(AccountEmailChangeRequest), [row(second, secrets.token_hex(32))]
            )
            await conn.execute(delete(User).where(User.id.in_([first, second])))
            left = (
                await conn.execute(select(func.count()).select_from(EMAIL_CHANGE_ROWS))
            ).scalar_one()
        assert left == 0
    finally:
        async with migrated_engine.begin() as conn:
            await conn.execute(delete(User).where(User.id.in_([first, second])))
