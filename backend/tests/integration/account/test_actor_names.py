"""Integration tests for ``account_service.actor_names`` (role-settings design D7, Q11).

The first public function the account module offers another module: it reads the
current name of each actor, or only the deletion code of a deleted one, with the
caller's session. Every branch is covered here, because the file sits in the
``account/service/`` directory that ``critical-coverage.json`` holds to 90% branch
coverage: found, deleted, not found, an empty set that sends no query, more than 100
identifiers, and an anonymised account without a deletion code.
"""

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from sqlalchemy import event, update
from sqlalchemy.ext.asyncio import AsyncSession

import app.modules.account.service as account_service
from app.modules.account.models import User
from tests.factories.accounts import add_user

pytestmark = pytest.mark.integration


@contextmanager
def _statements(db: AsyncSession) -> Iterator[list[str]]:
    """Collect every SQL statement the session's engine sends inside the block."""
    seen: list[str] = []
    engine = db.bind.sync_engine

    def record(*args: Any) -> None:
        seen.append(str(args[2]))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)


async def test_a_found_account_is_named_by_its_current_name(account_db: AsyncSession) -> None:
    user = await add_user(account_db, name="王小明")

    names = await account_service.actor_names(account_db, {user.id})

    assert names == {user.id: account_service.ActorName(name="王小明", deleted_code=None)}


async def test_a_deleted_account_is_named_by_its_deletion_code_only(
    account_db: AsyncSession,
) -> None:
    user = await add_user(
        account_db, name="已刪除的使用者", is_active=False, anonymized=True, deleted_code="7KQ2MX"
    )

    names = await account_service.actor_names(account_db, [user.id])

    assert names[user.id] == account_service.ActorName(name=None, deleted_code="7KQ2MX")


async def test_an_identifier_with_no_account_is_left_out(account_db: AsyncSession) -> None:
    user = await add_user(account_db)
    missing = uuid.uuid4()

    names = await account_service.actor_names(account_db, {user.id, missing})

    assert set(names) == {user.id}


async def test_an_empty_set_sends_no_query(account_db: AsyncSession) -> None:
    with _statements(account_db) as seen:
        names = await account_service.actor_names(account_db, set())

    assert names == {}
    assert seen == []


async def test_more_than_100_identifiers_is_a_programming_error(
    account_db: AsyncSession,
) -> None:
    ids = {uuid.uuid4() for _ in range(101)}

    with _statements(account_db) as seen, pytest.raises(ValueError, match="100"):
        await account_service.actor_names(account_db, ids)
    assert seen == []


async def test_exactly_100_identifiers_are_read_in_one_query(account_db: AsyncSession) -> None:
    user = await add_user(account_db)
    ids = {user.id} | {uuid.uuid4() for _ in range(99)}

    with _statements(account_db) as seen:
        names = await account_service.actor_names(account_db, ids)

    assert set(names) == {user.id}
    assert len(seen) == 1


async def test_an_anonymised_account_without_a_code_is_a_server_fault(
    account_db: AsyncSession,
) -> None:
    user = await add_user(account_db, is_active=False, anonymized=True)
    await account_db.execute(update(User).where(User.id == user.id).values(anonymized_code=None))
    await account_db.commit()

    with pytest.raises(ValueError, match="deletion code"):
        await account_service.actor_names(account_db, {user.id})


async def test_names_of_reads_only_the_four_columns(account_db: AsyncSession) -> None:
    user = await add_user(account_db)

    with _statements(account_db) as seen:
        await account_service.actor_names(account_db, {user.id})

    (statement,) = seen
    selected = statement.split("FROM")[0]
    for column in ("users.id", "users.name", "users.anonymized_at", "users.anonymized_code"):
        assert column in selected
    for column in ("users.email", "users.hashed_password", "users.role"):
        assert column not in selected
