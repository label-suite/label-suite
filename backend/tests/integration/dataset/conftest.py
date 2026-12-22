"""Fixtures of the dataset integration tests."""

import uuid
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from tests.factories.datasets import Imported, import_dataset
from tests.integration.conftest import clear_accounts, reset_audit_schema
from tests.integration.dataset_rows import write_user
from tests.support.dataset_drafts import draft_file


@pytest.fixture
async def dataset_engine(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the migrated test database without tasks, datasets or accounts."""
    await clear_accounts(migrated_engine)
    yield migrated_engine
    await clear_accounts(migrated_engine)


@pytest.fixture
async def audited_engine(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield ``dataset_engine``'s database for tests that seal a version.

    Sealing writes an audit record, which nobody can delete and which restricts deleting the
    account it names, so the audit table is rebuilt around the test.
    """
    await reset_audit_schema(migrated_engine)
    yield migrated_engine
    await reset_audit_schema(migrated_engine)


@pytest.fixture
async def db(audited_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(audited_engine, expire_on_commit=False)() as session:
        yield session


@pytest.fixture
async def user_id(audited_engine: AsyncEngine) -> uuid.UUID:
    return await write_user(audited_engine, "creator@example.com")


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return tmp_path / "uploads"


@pytest.fixture
async def base(db: AsyncSession, user_id: uuid.UUID, root: Path) -> Imported:
    """A sealed first version of two files."""
    imported, _ = await import_dataset(db, root, user_id, [draft_file("a"), draft_file("b")])
    return imported
