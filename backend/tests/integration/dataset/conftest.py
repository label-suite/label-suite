"""Fixtures of the dataset integration tests."""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.integration.conftest import clear_accounts, reset_audit_schema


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
