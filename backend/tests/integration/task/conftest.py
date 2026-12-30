"""Fixtures for the task integration tests that write audit records or send mail.

``audit_db`` is ``account_db`` for tests that write audit records (a change of a task's
data isolation): the numbers of the records start at 1 in every test; ``audit_client``
serves the harness app on top of it and stops before the reset on exit. ``mail_client``
serves the production app with mail configured, also on top of ``audit_db``, where
``resend`` answers the provider's API at the network boundary; ``mail_app`` lets a test
reach the app it serves. ``work_engine`` is the test database at an empty head, for the annotation
work schema tests that write rows directly. ``serve_defaults`` serves the harness app with other
default agreement thresholds registered; ``serve_source`` serves it with another dataset item
source, for the faults an imported dataset never has.
"""

from collections.abc import AsyncIterator, Callable, Iterator, Mapping
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.main import create_app
from app.modules.task.dataset_items import DatasetItemSource
from app.modules.task.output_types import get_output_type_catalog
from app.modules.task.service.dataset_sources import get_dataset_item_source
from tests.integration.conftest import reset_audit_schema
from tests.support import table_statistics
from tests.support.agreement import catalog_with
from tests.support.lockout import FakeLoginFailureStore
from tests.support.registration import mail_settings, serve
from tests.support.resend import FakeResend


@pytest.fixture
async def audit_db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield a session on the test database with no account, task or audit rows."""
    await reset_audit_schema(migrated_engine)
    try:
        async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
            yield session
    finally:
        await reset_audit_schema(migrated_engine)


@pytest.fixture
async def audit_client(app: FastAPI, audit_db: AsyncSession) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client for the harness app; its engine is disposed before ``audit_db`` resets."""
    async with serve(app) as http:
        yield http


@pytest.fixture
def resend(monkeypatch: pytest.MonkeyPatch) -> FakeResend:
    """Answer the mail provider's API at the network boundary."""
    fake = FakeResend()
    fake.install(monkeypatch)
    return fake


@pytest.fixture
def mail_app(tmp_path: Path, migrated_engine: AsyncEngine) -> FastAPI:
    """The production app with mail configured and one fake store for the counts."""
    app = create_app(mail_settings(tmp_path))
    store = FakeLoginFailureStore()
    app.state.login_failure_store = store
    app.state.reauth_attempt_store = store
    app.state.email_change_limit_store = store
    return app


@pytest.fixture
async def mail_client(
    mail_app: FastAPI, audit_db: AsyncSession, resend: FakeResend
) -> AsyncIterator[httpx.AsyncClient]:
    """Yield a client for the mail-configured app; stopped before ``audit_db`` resets."""
    async with serve(mail_app) as http:
        yield http


@pytest.fixture
async def work_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await reset_audit_schema(db_engine)
    try:
        yield db_engine
    finally:
        await reset_audit_schema(db_engine)


@pytest.fixture
async def counted_by_hand(migrated_engine: AsyncEngine) -> AsyncIterator[None]:
    """Give PostgreSQL tables as if just made, and count none until the test says so.

    For every test that looks at a plan or counts the rows a statement passes: what ran before it
    in the same database decides otherwise.
    """
    async with table_statistics.counted_by_hand(migrated_engine):
        yield


@pytest.fixture
def serve_defaults(app: FastAPI) -> Iterator[Callable[[Mapping[str, float | None]], None]]:
    """Yield a function that registers other default thresholds, as an edited catalog would."""

    def serve(defaults: Mapping[str, float | None]) -> None:
        catalog = catalog_with(defaults)
        # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
        app.dependency_overrides[get_output_type_catalog] = lambda: catalog

    yield serve
    # nosemgrep: label-suite-test-dependency-overrides -- T4 catalog is config, swapped here
    app.dependency_overrides.pop(get_output_type_catalog, None)


@pytest.fixture
def serve_source(app: FastAPI) -> Iterator[Callable[[DatasetItemSource], None]]:
    """Yield a function that serves the app with another dataset item source."""

    def serve(source: DatasetItemSource) -> None:
        # nosemgrep: label-suite-test-dependency-overrides -- T4 a fault no real dataset has
        app.dependency_overrides[get_dataset_item_source] = lambda: source

    yield serve
    # nosemgrep: label-suite-test-dependency-overrides -- T4 a fault no real dataset has
    app.dependency_overrides.pop(get_dataset_item_source, None)
