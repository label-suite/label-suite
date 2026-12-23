"""Shared fixtures for backend integration tests.

``account_db`` is a session on the same migrated test database the ``client`` app
uses (both are keyed on ``tmp_path``). PostgreSQL runs share one database, so the
eight account tables and the avatar orphan scan cursor, which has no foreign key to
cascade from, are emptied before and after each test; emptying ``users`` lifts the
Seeder protection triggers for that one delete. The task and dataset tables point at
``users`` with ``RESTRICT``, so they are emptied first in the same transaction; emptying the
dataset tables lifts the triggers that protect sealed versions. ``matrix_db`` rewrites
the role permission matrix to the registry's initial cells and version 1 before and after
each test that writes it. ``reset_audit_schema`` empties the
append-only ``audit_events`` the only way it can be emptied: by stepping its revision
down and up again.
"""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import cast

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import delete, exists, insert, inspect, select, text, update
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession, async_sessionmaker

from app.core.audit import AuditEvent
from app.modules.account.models import (
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountPasswordResetRequest,
    AccountPasswordToken,
    AccountRefreshToken,
    AccountRegistrationRequest,
    AccountSession,
    User,
)
from app.modules.account.models.avatar_reclaims import AccountAvatarOrphanScanCursor
from app.modules.admin.models import AdminRolePermission, AdminRolePermissionVersion
from app.modules.dataset.models import (
    Dataset,
    DatasetImportBatch,
    DatasetItem,
    DatasetVersion,
)
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    Submission,
    Task,
    TaskAnnotationAssignment,
    TaskAnnotationExclusion,
    TaskConfigVersion,
    TaskCreationRequest,
    TaskGuidelineVersion,
    TaskMemberInvitation,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from tests.conftest import alembic_config, run_alembic

ACCOUNT_MODELS = (
    AccountAvatarOrphanScanCursor,
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountPasswordResetRequest,
    AccountPasswordToken,
    AccountRegistrationRequest,
    AccountRefreshToken,
    AccountSession,
)
TASK_MODELS = (
    TaskTrialIaaResult,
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
    TaskMemberInvitation,
    TaskMembership,
    TaskCreationRequest,
    TaskConfigVersion,
    TaskGuidelineVersion,
    Task,
)
SEALED_MODELS = (DatasetItemPrivate, DatasetItem, DatasetImportBatch, DatasetVersion)
"""The tables whose triggers protect sealed versions, children first."""


async def clear_accounts(engine: AsyncEngine) -> None:
    """Delete every row of the task, dataset and eight account tables and the scan cursor.

    Everything goes in one transaction. The task tables are emptied first, then the dataset
    tables, because both restrict deleting accounts and a task restricts deleting the version
    it is bound to. So does the audit record that sealing a dataset leaves behind, which every
    task created through the API has.
    """
    async with engine.begin() as conn:
        await _delete_tasks_and_datasets(conn)
        await _delete_audit_events(conn)
        for model in ACCOUNT_MODELS:
            await conn.execute(delete(model))
        async with _triggers_lifted(conn, "users"):
            await conn.execute(delete(User))


async def _delete_audit_events(conn: AsyncConnection) -> None:
    """Delete the audit records, if the table is there and has any."""
    table = AuditEvent.__tablename__
    present = await conn.run_sync(lambda sync: inspect(sync).has_table(table))
    if present and await conn.scalar(select(exists(AuditEvent.id))):
        async with _triggers_lifted(conn, table):
            await conn.execute(delete(AuditEvent))


async def _delete_tasks_and_datasets(conn: AsyncConnection) -> None:
    """Delete every task and dataset row inside the caller's transaction, children first.

    The task's deferred foreign keys to its current versions and its current cycle are only
    checked on commit, so the cycles and versions can go before the tasks. A table that does
    not exist is skipped, as after ``reset_audit_schema`` or a migration test steps below it.
    A dataset version restricts deleting its parent row by row, so the lineage goes first.
    """
    present = await conn.run_sync(lambda sync: set(inspect(sync).get_table_names()))
    for model in TASK_MODELS:
        if model.__tablename__ in present:
            await conn.execute(delete(model))
    if Dataset.__tablename__ not in present or not await conn.scalar(select(exists(Dataset.id))):
        return
    async with _triggers_lifted(conn, *(model.__tablename__ for model in SEALED_MODELS)):
        await conn.execute(update(DatasetVersion).values(parent_version_id=None))
        for sealed_model in SEALED_MODELS:
            await conn.execute(delete(sealed_model))
    await conn.execute(delete(Dataset))


@asynccontextmanager
async def _triggers_lifted(conn: AsyncConnection, *tables: str) -> AsyncIterator[None]:
    """Lift the triggers of ``tables`` for the block, inside the caller's transaction.

    The Seeder triggers refuse to delete the Seeder row and the dataset triggers refuse to
    delete a sealed version, by design, and the audit log refuses to lose a record. Test
    cleanup is the one place that must do all of it, and
    no application code can. The triggers are back before the transaction commits; a failure
    rolls the whole step back, triggers included. PostgreSQL disables and re-enables them;
    SQLite has no switch, so they are dropped and recreated from their stored DDL.
    """
    if conn.dialect.name == "postgresql":
        for table in tables:
            await conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER USER"))
        yield
        for table in tables:
            await conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER USER"))
        return
    stored = text("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = :t")
    triggers = [row for table in tables for row in (await conn.execute(stored, {"t": table})).all()]
    for name, _ in triggers:
        await conn.execute(text(f'DROP TRIGGER "{name}"'))
    yield
    for _, ddl in triggers:
        await conn.exec_driver_sql(ddl)


CLOSED_LOCAL_PORT = 29871
"""A local TCP port nothing listens on, for "the database is unreachable" tests.

It lies below the ephemeral port ranges of Linux (32768-60999) and macOS (49152-65535), so
a ``bind`` to port 0 never hands it out: no other xdist worker's server can start on it
mid-test, as it could on a port probed free a moment earlier (pytest-xdist design D7). Its
five digits keep a check that the port number never leaks meaningful.
"""


AUDIT_PRIOR_REVISION = "01a3ae43a139"
"""The revision right below the audit log; stepping down to it drops ``audit_events`` and
the Seeder protection triggers above it, and no account table."""


async def reset_audit_schema(engine: AsyncEngine) -> None:
    """Leave ``engine`` at head with an empty ``audit_events`` and no account rows.

    Audit rows cannot be deleted and restrict deleting the accounts they name, so on a
    shared PostgreSQL database ``clear_accounts`` would fail once one exists. This steps
    down to the revision below the audit log (dropping the table and its triggers), clears
    the accounts while the table is gone, and upgrades to head again. It never goes down
    to base. The first ``upgrade head`` only brings a new database to head, so the step
    down has a revision to leave. Datasets go before the step down, because the dataset
    revision refuses to be taken back while one exists.
    """
    await run_alembic(engine, "upgrade", "head")
    async with engine.begin() as conn:
        await _delete_tasks_and_datasets(conn)
    await run_alembic(engine, "downgrade", AUDIT_PRIOR_REVISION)
    await clear_accounts(engine)
    await run_alembic(engine, "upgrade", "head")


@pytest.fixture
async def account_db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """Yield a session on the migrated test database with no account rows."""
    await clear_accounts(migrated_engine)
    async with async_sessionmaker(migrated_engine, expire_on_commit=False)() as session:
        yield session
    await clear_accounts(migrated_engine)


ACCOUNT_REVISION = "7bf0f909ce8f"
"""The account-group revision; the admin-group migration sits directly on top of it."""

ADMIN_REVISION = "4180e5b4471c"
"""The admin-group revision, whose literal seed ``reset_matrix`` writes back."""

REVIEWER_DATASET_REVISION = "cb38db9c3dd0"
"""The data-fix revision whose ``REVIEWER_DATASET_CELLS`` ``reset_matrix`` turns off."""

REGISTRATION_REVISION = "35fe8f207552"
"""The registration-request revision; the password-link tables sit directly on top of it."""


def _admin_seed() -> Callable[[datetime], list[dict[str, object]]]:
    """Return the admin-group migration's own builder of the 62 initial cells."""
    script = ScriptDirectory.from_config(alembic_config()).get_revision(ADMIN_REVISION)
    assert script is not None
    return cast(Callable[[datetime], list[dict[str, object]]], script.module._initial_cells)


def _reviewer_dataset_cells() -> tuple[tuple[str, str], ...]:
    """Return the reviewer data-fix revision's own literal list of the cells it turns off."""
    script = ScriptDirectory.from_config(alembic_config()).get_revision(REVIEWER_DATASET_REVISION)
    assert script is not None
    return cast(tuple[tuple[str, str], ...], script.module.REVIEWER_DATASET_CELLS)


async def reset_matrix(engine: AsyncEngine) -> None:
    """Rewrite the two matrix tables to the registry's 62 initial cells and version 1.

    Deletes every row of both tables, inserts the admin-group migration's literal seed
    again and then turns off the cells the reviewer data-fix revision lists, so no
    migration runs and any later revision's tables and rows are left as they are
    (authz-steps-3-4 design D9). The version stays at 1 on purpose: the reset only
    restores the registry's initial cells, and 1 is the shared fixture baseline, even
    though a database migrated to head holds version 2 because the data fix bumped it.
    That version 2 is checked by the tests that rebuild the matrix with the migrations
    (sidebar-task-role-disable design D2).
    """
    now = datetime.now(UTC)
    m = AdminRolePermission
    async with engine.begin() as conn:
        await conn.execute(delete(AdminRolePermissionVersion))
        await conn.execute(delete(m))
        await conn.execute(insert(m), _admin_seed()(now))
        for role_key, permission_key in _reviewer_dataset_cells():
            await conn.execute(
                update(m)
                .where(
                    m.role_type == "task",
                    m.role_key == role_key,
                    m.permission_key == permission_key,
                )
                .values(allowed=False)
            )
        await conn.execute(
            insert(AdminRolePermissionVersion), [{"id": 1, "version": 1, "updated_at": now}]
        )


@pytest.fixture
async def matrix_db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the migrated test engine with the initial matrix, and restore it afterwards.

    Every test that updates, deletes or inserts matrix rows uses this fixture, so a
    PostgreSQL run that shares one database never carries a changed matrix into the
    next test.
    """
    await reset_matrix(migrated_engine)
    try:
        yield migrated_engine
    finally:
        await reset_matrix(migrated_engine)
