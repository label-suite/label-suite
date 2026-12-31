"""Integration tests for the task-creation revision ``be8c6af4c475`` (task-new-create D10).

The revision adds ``task_guideline_version``, ``task_creation_request`` and the second batch
of ``task`` columns, and runs in either direction only while ``task`` is empty. These tests
check that it sits on the ceiling-fix revision under the task-member revision, and cover
the upgrade → downgrade → upgrade round trip and both stops on SQLite and PostgreSQL; the
structure at head is checked in ``tests/integration/task/test_task_schema.py``.

PostgreSQL runs share one database, so every test starts with ``downgrade base`` and ends
with the rows deleted and ``upgrade head``.
"""

import uuid
from datetime import UTC, datetime
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import (
    JSON,
    Connection,
    DateTime,
    Uuid,
    column,
    delete,
    func,
    insert,
    inspect,
    select,
    table,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.modules.account.models import User
from tests.conftest import alembic_config, run_alembic
from tests.factories.accounts import add_user
from tests.factories.tasks import add_task
from tests.integration.conftest import clear_accounts

pytestmark = pytest.mark.integration

CEILING_FIX_REVISION = "62c090bfe99d"
TASK_CREATION_REVISION = "be8c6af4c475"
TASK_MEMBER_REVISION = "5fc62f3609c4"
ANNOTATION_WORK_REVISION = "4ae0a68be1b3"
REVIEWER_DATASET_REVISION = "cb38db9c3dd0"
TRIAL_IAA_REVISION = "45b142204bb3"
TARGET_AGREEMENT_REVISION = "8d09a515c4bb"
TASK_CREATION_TABLES = frozenset({"task_guideline_version", "task_creation_request"})
TASK_SECOND_BATCH = frozenset(
    {"current_guideline_version_id", "sampling_value", "isolation_enabled", "force_guideline"}
)


def test_the_task_creation_revision_sits_on_the_ceiling_data_fix_under_the_member_revision() -> (
    None
):
    chain = {
        "e4c8b1f7a92d": "b7d2c9e4f135",
        "b7d2c9e4f135": "a3f6d08b27c1",
        "a3f6d08b27c1": "c4a7e19d5b83",
        "c4a7e19d5b83": "9c1e5b7a3d42",
        "9c1e5b7a3d42": "b7e2c94d1a60",
        "b7e2c94d1a60": "f4b7d2c81e63",
        "f4b7d2c81e63": "671e782c4693",
        "671e782c4693": "e5a8c1d74f20",
        "e5a8c1d74f20": "d8b4f6a21c95",
        "d8b4f6a21c95": "d1a7c4e90b35",
        "d1a7c4e90b35": "c3f1a9d07e52",
        "c3f1a9d07e52": "c6f2a9d41b73",
        "c6f2a9d41b73": "b4e8d1c60a27",
        "b4e8d1c60a27": "a7d3e5f1b208",
        "a7d3e5f1b208": "a7c3e5190b42",
        "a7c3e5190b42": "e2c94b7d10a6",
        "e2c94b7d10a6": TARGET_AGREEMENT_REVISION,
        TARGET_AGREEMENT_REVISION: TRIAL_IAA_REVISION,
        TRIAL_IAA_REVISION: REVIEWER_DATASET_REVISION,
        REVIEWER_DATASET_REVISION: ANNOTATION_WORK_REVISION,
        ANNOTATION_WORK_REVISION: TASK_MEMBER_REVISION,
        TASK_MEMBER_REVISION: TASK_CREATION_REVISION,
        TASK_CREATION_REVISION: CEILING_FIX_REVISION,
        CEILING_FIX_REVISION: "c5917723a094",
        "c5917723a094": "504d4e0682a9",
    }

    script = ScriptDirectory.from_config(alembic_config())

    assert len(script.get_heads()) == 1
    assert {r: getattr(script.get_revision(r), "down_revision", None) for r in chain} == chain


async def _versions(engine: AsyncEngine) -> list[str]:
    async with engine.connect() as conn:
        rows = await conn.execute(text("SELECT version_num FROM alembic_version"))
        return list(rows.scalars())


def _user_row(user_id: uuid.UUID, now: datetime) -> dict[str, object]:
    return {
        "id": user_id,
        "email": f"task-creation-{user_id.hex[:12]}@example.test",
        "name": "Task Creation Example",
        "role": "user",
        "is_active": True,
        "created_at": now,
        "updated_at": now,
    }


# The task rows at the ceiling-fix revision, written without the models (they now carry
# the second batch of columns, which that revision does not have).
TASKS_V1 = table(
    "task",
    column("id", Uuid),
    column("created_by_user_id", Uuid),
    column("current_config_version_id", Uuid),
    column("name"),
    column("status"),
    column("created_at", DateTime(timezone=True)),
    column("updated_at", DateTime(timezone=True)),
)
CONFIGS_V1 = table(
    "task_config_version",
    column("id", Uuid),
    column("task_id", Uuid),
    column("version_no"),
    column("config_payload", JSON().with_variant(JSONB(), "postgresql")),
    column("content_digest"),
    column("created_at", DateTime(timezone=True)),
)


def _task_shape(connection: Connection) -> dict[str, Any]:
    """Read the tables, the task columns and the task indexes and constraint names."""
    inspector = inspect(connection)
    return {
        "tables": set(inspector.get_table_names()),
        "task_columns": {col["name"] for col in inspector.get_columns("task")},
        "task_indexes": {ix["name"] for ix in inspector.get_indexes("task")},
        "task_fks": {fk["name"] for fk in inspector.get_foreign_keys("task")},
        "task_checks": {ck["name"] for ck in inspector.get_check_constraints("task")},
    }


async def _shape(engine: AsyncEngine) -> dict[str, Any]:
    async with engine.connect() as conn:
        return await conn.run_sync(_task_shape)


async def _count_rows(engine: AsyncEngine, name: str) -> int:
    async with engine.connect() as conn:
        return (await conn.execute(select(func.count()).select_from(table(name)))).scalar_one()


async def test_task_creation_revision_up_down_up_round_trip(db_engine: AsyncEngine) -> None:
    """upgrade → downgrade → upgrade 往返: the two tables and four columns come and go."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", CEILING_FIX_REVISION)
    try:
        before = await _shape(db_engine)
        await run_alembic(db_engine, "upgrade", TASK_CREATION_REVISION)
        upgraded = await _shape(db_engine)
        await run_alembic(db_engine, "downgrade", CEILING_FIX_REVISION)
        downgraded = await _shape(db_engine)
        await run_alembic(db_engine, "upgrade", TASK_CREATION_REVISION)
        again = await _shape(db_engine)
    finally:
        await run_alembic(db_engine, "upgrade", "head")

    assert upgraded["tables"] == before["tables"] | TASK_CREATION_TABLES
    assert upgraded["task_columns"] == before["task_columns"] | TASK_SECOND_BATCH
    assert upgraded["task_indexes"] == before["task_indexes"] == {"ix_task_updated_at_id"}
    assert upgraded["task_fks"] == before["task_fks"] | {"fk_task_id_task_guideline_version"}
    assert upgraded["task_checks"] == before["task_checks"] | {"ck_task_sampling_value_positive"}
    assert downgraded == before
    assert again == upgraded


async def _seed_task_at_ceiling_fix(engine: AsyncEngine) -> uuid.UUID:
    """Write one account and one task with its first version at the ceiling-fix revision."""
    now = datetime.now(UTC)
    user_id, task_id, version_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    async with engine.begin() as conn:
        await conn.execute(insert(User), [_user_row(user_id, now)])
        await conn.execute(
            insert(TASKS_V1),
            [
                {
                    "id": task_id,
                    "created_by_user_id": user_id,
                    "current_config_version_id": version_id,
                    "name": "Made-up task",
                    "status": "draft",
                    "created_at": now,
                    "updated_at": now,
                }
            ],
        )
        await conn.execute(
            insert(CONFIGS_V1),
            [
                {
                    "id": version_id,
                    "task_id": task_id,
                    "version_no": 1,
                    "config_payload": {"outputs": ["single_label"]},
                    "content_digest": "0" * 64,
                    "created_at": now,
                }
            ],
        )
    return task_id


async def test_task_creation_upgrade_stops_when_task_has_rows(db_engine: AsyncEngine) -> None:
    """``task`` 有列時 upgrade 停下: nothing changes and the revision stays put."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", CEILING_FIX_REVISION)
    try:
        await _seed_task_at_ceiling_fix(db_engine)
        before = await _shape(db_engine)

        with pytest.raises(RuntimeError, match="task has 1 row"):
            await run_alembic(db_engine, "upgrade", TASK_CREATION_REVISION)

        after = await _shape(db_engine)
        versions = await _versions(db_engine)
        tasks = await _count_rows(db_engine, "task")
    finally:
        async with db_engine.begin() as conn:
            await conn.execute(delete(CONFIGS_V1))
            await conn.execute(delete(TASKS_V1))
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "upgrade", "head")

    assert versions == [CEILING_FIX_REVISION]
    assert after == before
    assert tasks == 1


async def test_task_creation_downgrade_stops_when_task_has_rows(db_engine: AsyncEngine) -> None:
    """``task`` 有列時 downgrade 停下: the guideline and the task stay at head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        async with async_sessionmaker(db_engine, expire_on_commit=False)() as db:
            user = await add_user(db, email="task-creation-down@example.test", plain=None)
            await add_task(db, created_by=user.id)
        # The annotation work and task-member revisions above step down with rows; this one
        # must not.
        await run_alembic(db_engine, "downgrade", TASK_CREATION_REVISION)
        before = await _shape(db_engine)

        with pytest.raises(RuntimeError, match="task has 1 row"):
            await run_alembic(db_engine, "downgrade", CEILING_FIX_REVISION)

        after = await _shape(db_engine)
        versions = await _versions(db_engine)
        counts = (
            await _count_rows(db_engine, "task"),
            await _count_rows(db_engine, "task_guideline_version"),
        )
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "upgrade", "head")

    assert versions == [TASK_CREATION_REVISION]
    assert after == before
    assert counts == (1, 1)
