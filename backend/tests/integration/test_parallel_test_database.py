"""Integration test for the per-worker PostgreSQL database (pytest-xdist design D4).

Under ``pytest -n`` each worker must run on ``<base database>_<worker id>``, created for it by
``tests/conftest.py``; without ``-n`` the run uses the database ``TEST_DATABASE_URL`` names.
The expected name is derived here from the raw environment, not from ``tests.conftest``, so
the test does not just repeat the value under test. SQLite runs skip it at collection time.
"""

import os

import pytest
from sqlalchemy import make_url, text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import TEST_DATABASE_URL

pytestmark = pytest.mark.integration

requires_postgres = pytest.mark.skipif(
    TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)"
)


def _expected_database() -> str:
    base = make_url(os.environ["TEST_DATABASE_URL"]).database
    assert base
    worker = os.environ.get("PYTEST_XDIST_WORKER")
    return base if worker is None else f"{base}_{worker}"


@pytest.mark.postgres
@requires_postgres
async def test_tests_connect_to_this_workers_own_database(db_engine: AsyncEngine) -> None:
    async with db_engine.connect() as connection:
        current = (await connection.execute(text("SELECT current_database()"))).scalar_one()

    assert current == _expected_database()


@pytest.mark.postgres
@requires_postgres
async def test_a_parallel_worker_never_uses_the_base_database(db_engine: AsyncEngine) -> None:
    base = make_url(os.environ["TEST_DATABASE_URL"]).database
    worker = os.environ.get("PYTEST_XDIST_WORKER")

    async with db_engine.connect() as connection:
        current = (await connection.execute(text("SELECT current_database()"))).scalar_one()

    if worker is None:
        assert current == base
    else:
        assert current != base
        assert current.endswith(f"_{worker}")
