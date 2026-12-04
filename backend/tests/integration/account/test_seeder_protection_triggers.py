"""Integration tests for the Seeder protection triggers on ``users`` (design D5).

Covers the database half of spec ``user-management`` "移除 Seeder 管理員的保護"
(06-01-S39): deleting the Seeder row, clearing its flag, deactivating it and demoting
it are each rejected by the database on SQLite and on PostgreSQL, and the row stays as
it was. Also covers what the triggers must leave alone: the initialisation command's
``INSERT``, in-place edits of the Seeder row's other columns, and every write to a
regular row. The writes go straight to the database, never through the API. SQLite's
``REPLACE`` exists on that tier only and deletes a conflicting row without firing the
``DELETE`` trigger, so it gets a test of its own that a PostgreSQL run does not collect.
"""

import io
import secrets
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Executable, delete, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.account.models import User
from app.modules.account.repository import UserRepository
from app.scripts.create_seeder import run
from tests.conftest import TEST_DATABASE_URL, make_test_database_settings

pytestmark = pytest.mark.integration

WHEN = datetime(2026, 12, 4, 9, 0, tzinfo=UTC)
SEEDER_EMAIL = "seeder@example.test"
MEMBER_EMAIL = "member@example.test"
SNAPSHOT = (User.id, User.email, User.name, User.role, User.is_active, User.is_seeder)


def _values(*, email: str, role: str = "user", is_seeder: bool = False) -> dict[str, Any]:
    return {
        "id": uuid.uuid4(),
        "email": email,
        "name": "Example Account",
        "role": role,
        "is_active": True,
        "is_seeder": is_seeder,
        "created_at": WHEN,
        "updated_at": WHEN,
    }


async def _add(engine: AsyncEngine, **kwargs: Any) -> uuid.UUID:
    values = _values(**kwargs)
    async with engine.begin() as conn:
        await conn.execute(insert(User), [values])
    return uuid.UUID(str(values["id"]))


async def _seeder(engine: AsyncEngine) -> uuid.UUID:
    return await _add(engine, email=SEEDER_EMAIL, role="super_admin", is_seeder=True)


async def _row(engine: AsyncEngine, user_id: uuid.UUID) -> tuple[Any, ...] | None:
    async with engine.connect() as conn:
        found = (await conn.execute(select(*SNAPSHOT).where(User.id == user_id))).one_or_none()
    return None if found is None else tuple(found)


async def _write(engine: AsyncEngine, statement: Executable) -> None:
    async with engine.begin() as conn:
        await conn.execute(statement)


def _protected_writes(seeder_id: uuid.UUID) -> dict[str, Executable]:
    on_seeder = User.id == seeder_id
    return {
        "delete": delete(User).where(on_seeder),
        "clear_flag": update(User).where(on_seeder).values(is_seeder=False),
        "deactivate": update(User).where(on_seeder).values(is_active=False),
        "demote": update(User).where(on_seeder).values(role="user"),
    }


@pytest.mark.parametrize("write", ["delete", "clear_flag", "deactivate", "demote"])
async def test_each_direct_write_that_removes_the_protection_is_rejected(
    account_db: AsyncSession, migrated_engine: AsyncEngine, write: str
) -> None:
    """[06-01-S39] The database rejects the write; the Seeder admin stays unchanged."""
    seeder_id = await _seeder(migrated_engine)
    before = await _row(migrated_engine, seeder_id)

    with pytest.raises(IntegrityError):
        await _write(migrated_engine, _protected_writes(seeder_id)[write])

    assert before is not None
    assert await _row(migrated_engine, seeder_id) == before


async def test_a_regular_account_cannot_be_flagged_as_the_seeder(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    member_id = await _add(migrated_engine, email=MEMBER_EMAIL, role="super_admin")

    with pytest.raises(IntegrityError):
        await _write(
            migrated_engine, update(User).where(User.id == member_id).values(is_seeder=True)
        )

    assert await _row(migrated_engine, member_id) == (
        member_id,
        MEMBER_EMAIL,
        "Example Account",
        "super_admin",
        True,
        False,
    )


async def test_the_seeder_row_keeps_accepting_edits_to_its_other_columns(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    seeder_id = await _seeder(migrated_engine)

    await _write(
        migrated_engine,
        update(User)
        .where(User.id == seeder_id)
        .values(
            name="Renamed Seeder",
            email="renamed-seeder@example.test",
            role="super_admin",
            is_active=True,
            is_seeder=True,
            credential_version=User.credential_version + 1,
        ),
    )

    assert await _row(migrated_engine, seeder_id) == (
        seeder_id,
        "renamed-seeder@example.test",
        "Renamed Seeder",
        "super_admin",
        True,
        True,
    )


async def test_a_regular_account_can_still_be_deactivated_demoted_and_deleted(
    account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    await _seeder(migrated_engine)
    member_id = await _add(migrated_engine, email=MEMBER_EMAIL, role="super_admin")
    on_member = User.id == member_id

    await _write(migrated_engine, update(User).where(on_member).values(is_active=False))
    await _write(migrated_engine, update(User).where(on_member).values(role="user"))
    assert await _row(migrated_engine, member_id) == (
        member_id,
        MEMBER_EMAIL,
        "Example Account",
        "user",
        False,
        False,
    )

    await _write(migrated_engine, delete(User).where(on_member))
    assert await _row(migrated_engine, member_id) is None


async def test_the_initialisation_command_still_inserts_the_seeder_admin(
    tmp_path: Path, account_db: AsyncSession, migrated_engine: AsyncEngine
) -> None:
    """[06-01-S39] The protection leaves the initialisation command's ``INSERT`` working."""
    out, err = io.StringIO(), io.StringIO()

    code = await run(
        ["--email", SEEDER_EMAIL, "--name", "Seeder", "--password-stdin"],
        stdin=io.StringIO("Aa1" + secrets.token_urlsafe(12) + "\n"),
        stdout=out,
        stderr=err,
        settings=make_test_database_settings(tmp_path),
        read_secret=lambda prompt: "",
        interactive=False,
    )

    assert code == 0, out.getvalue() + err.getvalue()
    seeder = await UserRepository(account_db).get_seeder()
    assert seeder is not None
    assert (seeder.email, seeder.role, seeder.is_active, seeder.is_seeder) == (
        SEEDER_EMAIL,
        "super_admin",
        True,
        True,
    )


if TEST_DATABASE_URL is None:
    # REPLACE is SQLite syntax, so a PostgreSQL run does not collect this test at all.

    async def test_sqlite_replace_cannot_remove_the_seeder_row(
        account_db: AsyncSession, migrated_engine: AsyncEngine
    ) -> None:
        seeder_id = await _seeder(migrated_engine)
        before = await _row(migrated_engine, seeder_id)
        newcomer = _values(email="newcomer@example.test", role="super_admin", is_seeder=True)
        same_email = _values(email=SEEDER_EMAIL)

        for values in (newcomer, same_email):
            with pytest.raises(IntegrityError):
                await _write(migrated_engine, insert(User).prefix_with("OR REPLACE").values(values))

        assert await _row(migrated_engine, seeder_id) == before
