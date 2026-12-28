"""Fixtures for the task integration tests that write audit records or send mail.

``audit_db`` is ``account_db`` for tests that write audit records (a change of a task's
data isolation): audit rows cannot be deleted and restrict deleting the accounts they
name, so it resets the audit schema around the test, after emptying the task tables (the
task revision refuses to step down over task rows); ``audit_client`` serves the harness
app on top of it and stops before the reset on exit. ``mail_client`` serves the
production app with mail configured, also on top of ``audit_db``, where ``resend``
answers the provider's API at the network boundary; ``mail_app`` lets a test reach the
app it serves. ``work_engine`` is the test database at an empty head, for the annotation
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
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    AnnotationReviewRevision,
    AnnotationReviewUnit,
    Submission,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskExport,
    TaskExportRun,
    TaskGuidelineConfirmation,
    TaskGuidelineVersion,
    TaskMemberInvitation,
    TaskMemberInvitationTrace,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialRound,
)
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.output_types import get_output_type_catalog
from app.modules.task.service.dataset_sources import get_dataset_item_source
from tests.conftest import run_alembic
from tests.integration.conftest import clear_accounts, reset_audit_schema
from tests.support.agreement import catalog_with
from tests.support.lockout import FakeLoginFailureStore
from tests.support.protected_tables import delete_rows, empty_history
from tests.support.registration import mail_settings, serve
from tests.support.resend import FakeResend

TASK_TABLES = (
    TaskExportRun,
    TaskExport,
    AnnotationReviewRevision,
    AnnotationReviewDraft,
    AnnotationReviewUnit,
    TaskAnnotationExclusion,
    AnnotationHistoryEvent,
    AnnotationRecord,
    Submission,
    TaskAnnotationAssignment,
    TaskRunItem,
    TaskRun,
    TaskSampleSnapshot,
    TaskTrialRound,
    TaskRunCycle,
    TaskReviewerRosterMember,
    TaskMemberInvitationTrace,
    TaskMemberInvitation,
    TaskMembership,
    TaskCreationRequest,
    TaskConfigVersion,
    TaskGuidelineConfirmation,
    TaskGuidelineVersion,
    Task,
)
"""The task tables, children first."""


async def _reset(engine: AsyncEngine) -> None:
    """Empty the task tables, then reset the audit schema and the accounts."""
    await run_alembic(engine, "upgrade", "head")
    async with engine.begin() as conn:
        await delete_rows(conn, TASK_TABLES)
    await reset_audit_schema(engine)


@pytest.fixture
async def audit_db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield a session on the test database with no account, task or audit rows."""
    await _reset(migrated_engine)
    try:
        async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
            yield session
    finally:
        await _reset(migrated_engine)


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
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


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
