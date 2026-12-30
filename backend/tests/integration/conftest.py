"""Shared fixtures for backend integration tests.

``account_db`` is a session on the same migrated test database the ``client`` app
uses (both are keyed on ``tmp_path``). PostgreSQL runs share one database, so the
account tables and the avatar orphan scan cursor, which has no foreign key to
cascade from, are emptied before and after each test; emptying ``users`` lifts the
Seeder protection triggers for that one delete. The task and dataset tables point at
``users`` with ``RESTRICT``, so they are emptied first in the same transaction; emptying the
dataset tables lifts the triggers that protect sealed versions. ``matrix_db`` rewrites
the role permission matrix to the registry's initial cells and version 1 before each test
that writes it, and to what the migrations make after it. ``reset_audit_schema`` brings any
database to an empty head, the append-only ``audit_events`` included.
"""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import cast

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import delete, exists, func, insert, inspect, select, update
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
from app.modules.account.models.deletion_requests import UserDeletionRequest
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
    TaskItemSearchText,
    TaskMemberInvitation,
    TaskMemberInvitationTrace,
    TaskMembership,
    TaskReviewerRosterMember,
    TaskRun,
    TaskRunCycle,
    TaskRunItem,
    TaskSampleSnapshot,
    TaskTrialIaaResult,
    TaskTrialRound,
)
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from app.modules.task.models.review_drafts import AnnotationReviewDraft
from app.modules.task.models.rulings import AnnotationArbitrationVote, AnnotationFinalAnswer
from tests.conftest import alembic_config, migrate_to_head
from tests.support.protected_tables import delete_rows, triggers_lifted

ACCOUNT_MODELS = (
    AccountAvatarOrphanScanCursor,
    AccountEmailChangeRequest,
    AccountNotificationPreference,
    AccountPasswordResetRequest,
    AccountPasswordToken,
    AccountRegistrationRequest,
    AccountRefreshToken,
    AccountSession,
    UserDeletionRequest,
)
TASK_MODELS = (
    TaskExportRun,
    TaskExport,
    TaskItemSearchText,
    TaskTrialIaaResult,
    AnnotationExceptionResolution,
    AnnotationFinalAnswer,
    AnnotationArbitrationVote,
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
SEALED_MODELS = (DatasetItemPrivate, DatasetItem, DatasetImportBatch, DatasetVersion)
"""The tables whose triggers protect sealed versions, children first."""
CLEARED_MODELS = (*TASK_MODELS, *SEALED_MODELS, Dataset, AuditEvent, *ACCOUNT_MODELS, User)
"""Every table ``clear_accounts`` empties; the avatar candidates go with their account."""


async def clear_accounts(engine: AsyncEngine) -> None:
    """Delete every row of the task, dataset, audit and account tables.

    Everything goes in one transaction. The task tables are emptied first, then the dataset
    tables, because both restrict deleting accounts and a task restricts deleting the version
    it is bound to. So do the audit records, which name the account that acted.
    """
    async with engine.begin() as conn:
        await _delete_tasks_and_datasets(conn)
        await _delete_audit_events(conn)
        for model in ACCOUNT_MODELS:
            await conn.execute(delete(model))
        async with triggers_lifted(conn, "users"):
            await conn.execute(delete(User))


async def _delete_audit_events(conn: AsyncConnection) -> None:
    """Delete the audit records, if the table is there, and number the next ones from 1.

    SQLite starts again by itself in an empty table. PostgreSQL keeps counting, also after an
    insert that was rolled back, so its sequence is set back every time.
    """
    table = AuditEvent.__tablename__
    if not await conn.run_sync(lambda sync: inspect(sync).has_table(table)):
        return
    if await conn.scalar(select(exists(AuditEvent.id))):
        async with triggers_lifted(conn, table):
            await conn.execute(delete(AuditEvent))
    if conn.dialect.name == "postgresql":
        sequence = func.pg_get_serial_sequence(table, "id")
        await conn.execute(select(func.setval(sequence, 1, False)))


async def _delete_tasks_and_datasets(conn: AsyncConnection) -> None:
    """Delete every task and dataset row inside the caller's transaction, children first.

    The task's deferred foreign keys to its current versions and its current cycle are only
    checked on commit, so the cycles and versions can go before the tasks. A table that does
    not exist is skipped, as after ``reset_audit_schema`` or a migration test steps below it.
    A dataset version restricts deleting its parent row by row, so the lineage goes first.
    """
    present = await conn.run_sync(lambda sync: set(inspect(sync).get_table_names()))
    await delete_rows(conn, (model for model in TASK_MODELS if model.__tablename__ in present))
    if Dataset.__tablename__ not in present or not await conn.scalar(select(exists(Dataset.id))):
        return
    async with triggers_lifted(conn, *(model.__tablename__ for model in SEALED_MODELS)):
        await conn.execute(update(DatasetVersion).values(parent_version_id=None))
        for sealed_model in SEALED_MODELS:
            await conn.execute(delete(sealed_model))
    await conn.execute(delete(Dataset))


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
    """Leave ``engine`` at head without an account, a task, a dataset or an audit record.

    The database may be new, at head with rows, or at an older revision with rows, as a
    migration test leaves it. Nothing is stepped down: the rows are deleted, with the triggers
    that refuse it lifted for that one transaction. The role permission matrix is
    left alone; a test that changes it uses ``matrix_db``.
    """
    await migrate_to_head(engine)
    await clear_accounts(engine)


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


MIGRATED_MATRIX_VERSION = 2
"""The matrix version of a database migrated to head: the reviewer data fix raised it once."""


async def reset_matrix(engine: AsyncEngine, *, version: int = 1) -> None:
    """Rewrite the two matrix tables to the registry's 62 initial cells and ``version``.

    Deletes every row of both tables, inserts the admin-group migration's literal seed
    again and then turns off the cells the reviewer data-fix revision lists, so no
    migration runs and any later revision's tables and rows are left as they are
    (authz-steps-3-4 design D9). The version is 1 unless given, the baseline of the tests that
    change the matrix, even though a database migrated to head holds
    ``MIGRATED_MATRIX_VERSION`` (sidebar-task-role-disable design D2). ``changed_matrix``
    puts that one back for the next test.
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
            insert(AdminRolePermissionVersion), [{"id": 1, "version": version, "updated_at": now}]
        )


@asynccontextmanager
async def changed_matrix(engine: AsyncEngine) -> AsyncIterator[None]:
    """Give the block the initial matrix at version 1, then leave the one the migrations make."""
    await reset_matrix(engine)
    try:
        yield
    finally:
        await reset_matrix(engine, version=MIGRATED_MATRIX_VERSION)


@pytest.fixture
async def matrix_db(migrated_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the migrated test engine with the initial matrix at version 1.

    Every test that updates, deletes or inserts matrix rows uses this fixture, so a
    PostgreSQL run that shares one database never carries a changed matrix into the
    next test, which finds the matrix and the version the migrations make.
    """
    async with changed_matrix(migrated_engine):
        yield migrated_engine
