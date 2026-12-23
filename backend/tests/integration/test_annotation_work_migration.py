"""Integration tests for the annotation work revision ``4ae0a68be1b3`` (submission-tables D3).

The revision only creates the nine annotation work tables and their indexes on top of the
task-member revision. These tests check that it sits right after that revision, with only
the reviewer dataset-cell data fix, the trial IAA result table, the later ``task`` columns
and the dataset tables above it, and
cover the spec ``database-migration`` scenario "九張表在兩種資料庫都能升級也能還原": with one row
in each of the nine tables, stepping down drops exactly those tables, and the IAA result
table of a later revision, and keeps the
task, its versions, the membership and the account, and stepping up again brings the nine
back empty. The structure at head and the constraints are checked in
``tests/integration/task/test_annotation_work_schema.py``.

PostgreSQL runs share one database, so every test starts with ``downgrade base`` and ends
with the rows deleted and ``upgrade head``.
"""

from collections.abc import AsyncIterator

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, func, inspect, select, table
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.account.models import User
from app.modules.task.models import Task, TaskConfigVersion, TaskGuidelineVersion, TaskMembership
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import ANNOTATION_WORK_TABLES, write_chain
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import DATASET_TABLES
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

TASK_MEMBER_REVISION = "5fc62f3609c4"
ANNOTATION_WORK_REVISION = "4ae0a68be1b3"
REVIEWER_DATASET_REVISION = "cb38db9c3dd0"
TRIAL_IAA_REVISION = "45b142204bb3"
TARGET_AGREEMENT_REVISION = "8d09a515c4bb"
CURRENT_CYCLE_REVISION = "e2c94b7d10a6"
TRIAL_IAA_TABLE = "task_trial_iaa_result"
EXCLUSION_TABLE = "task_annotation_exclusion"


def test_the_annotation_work_revision_sits_after_the_task_member_revision_under_the_head() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(ANNOTATION_WORK_REVISION)
    data_fix = script.get_revision(REVIEWER_DATASET_REVISION)
    head = script.get_revision(TRIAL_IAA_REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == TASK_MEMBER_REVISION
    assert data_fix is not None
    assert data_fix.down_revision == ANNOTATION_WORK_REVISION
    assert head is not None
    assert head.down_revision == REVIEWER_DATASET_REVISION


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


def _table_names(connection: Connection) -> set[str]:
    return set(inspect(connection).get_table_names())


async def _counts(engine: AsyncEngine, names: frozenset[str]) -> dict[str, int]:
    async with engine.connect() as conn:
        return {
            name: (await conn.execute(select(func.count()).select_from(table(name)))).scalar_one()
            for name in sorted(names)
        }


async def test_stepping_down_with_rows_drops_only_the_nine_tables_and_up_restores_them(
    work_engine: AsyncEngine,
) -> None:
    """九張表在兩種資料庫都能升級也能還原.

    The rows are written one revision below the dataset tables, which do not step down while a
    dataset exists.
    """
    await run_alembic(work_engine, "downgrade", CURRENT_CYCLE_REVISION)
    chain = await write_chain(work_engine, "annotation-work-migration@example.test")
    async with work_engine.connect() as conn:
        before = await conn.run_sync(_table_names)
    assert await _counts(work_engine, ANNOTATION_WORK_TABLES) == dict.fromkeys(
        ANNOTATION_WORK_TABLES, 1
    )

    await run_alembic(work_engine, "downgrade", TASK_MEMBER_REVISION)
    async with work_engine.connect() as conn:
        downgraded = await conn.run_sync(_table_names)
        kept = (
            (
                await conn.execute(select(func.count()).where(User.id == chain.scope.user_id))
            ).scalar_one(),
            (
                await conn.execute(select(func.count()).where(Task.id == chain.scope.task_id))
            ).scalar_one(),
            (
                await conn.execute(
                    select(func.count()).where(
                        TaskConfigVersion.id == chain.scope.config_version_id
                    )
                )
            ).scalar_one(),
            (
                await conn.execute(
                    select(func.count()).where(
                        TaskGuidelineVersion.id == chain.scope.guideline_version_id
                    )
                )
            ).scalar_one(),
            (
                await conn.execute(
                    select(func.count()).where(TaskMembership.id == chain.scope.membership_id)
                )
            ).scalar_one(),
        )

    await run_alembic(work_engine, "upgrade", "head")
    async with work_engine.connect() as conn:
        again = await conn.run_sync(_table_names)
    counts_again = await _counts(work_engine, ANNOTATION_WORK_TABLES)

    assert ANNOTATION_WORK_TABLES <= before
    assert downgraded == before - ANNOTATION_WORK_TABLES - {TRIAL_IAA_TABLE}
    assert kept == (1, 1, 1, 1, 1)
    assert again == before | DATASET_TABLES | {EXCLUSION_TABLE}
    assert counts_again == dict.fromkeys(ANNOTATION_WORK_TABLES, 0)
