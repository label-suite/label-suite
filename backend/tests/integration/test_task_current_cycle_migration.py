"""Integration tests for the current-cycle revision ``e2c94b7d10a6`` (trial-rounds D6).

The revision adds ``task.current_run_cycle_id``, a nullable deferred foreign key to
``task_run_cycle``, points existing tasks at their cycle, and changes nothing else. These
tests cover the three scenarios of the spec ``database-migration`` requirement
"任務指向目前的發布週期的欄位可升可降" on SQLite and PostgreSQL, and that both directions run in
one transaction, as ``alembic upgrade`` does.

Rows are written with Core ``insert`` at the revision below, where the column does not exist
yet: Core leaves out a nullable column that no value was given for, the ORM does not.
The comparisons stop at this revision, so tables of later revisions do not enter them.
PostgreSQL runs share one database, so every test starts with ``downgrade base`` and ends
with the rows deleted and ``upgrade head``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic import command
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, func, insert, inspect, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, async_sessionmaker

from app.modules.task.models import (
    Task,
    TaskConfigVersion,
    TaskGuidelineVersion,
    TaskMembership,
    TaskRunCycle,
)
from tests.conftest import alembic_config, run_alembic
from tests.factories.accounts import add_user
from tests.integration.annotation_work_rows import DIGEST, WHEN, TaskScope, cycle_row, write_scope
from tests.integration.conftest import clear_accounts

pytestmark = pytest.mark.integration

TARGET_AGREEMENT_REVISION = "8d09a515c4bb"
CURRENT_CYCLE_REVISION = "e2c94b7d10a6"
COLUMN = "current_run_cycle_id"
LATER_COLUMNS = {"dataset_version_id"}
"""Columns that later revisions add to ``task``; they do not exist at the two compared here."""
OTHER_COLUMNS = [c for c in Task.__table__.columns if c.name not in {COLUMN, *LATER_COLUMNS}]
KEPT_MODELS = (Task, TaskMembership, TaskConfigVersion, TaskGuidelineVersion, TaskRunCycle)


def test_the_revision_sits_on_the_target_agreement_revision() -> None:
    revision = ScriptDirectory.from_config(alembic_config()).get_revision(CURRENT_CYCLE_REVISION)

    assert revision is not None
    assert revision.down_revision == TARGET_AGREEMENT_REVISION


@pytest.fixture
async def cycle_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


async def _insert_task(conn: AsyncConnection, user_id: uuid.UUID, status: str) -> TaskScope:
    """Write one task, its two versions and one membership without the new column."""
    scope = TaskScope(
        user_id=user_id,
        task_id=uuid.uuid4(),
        config_version_id=uuid.uuid4(),
        guideline_version_id=uuid.uuid4(),
        membership_id=uuid.uuid4(),
    )
    await conn.execute(
        insert(Task).values(
            id=scope.task_id,
            created_by_user_id=user_id,
            current_config_version_id=scope.config_version_id,
            current_guideline_version_id=scope.guideline_version_id,
            sampling_value=3,
            target_agreement_overrides={"entity_recognition": 0.755},
            name=f"Made-up {status} task",
            status=status,
            created_at=WHEN,
            updated_at=WHEN,
        )
    )
    await conn.execute(
        insert(TaskConfigVersion).values(
            id=scope.config_version_id,
            task_id=scope.task_id,
            version_no=1,
            config_payload={"outputs": ["single_label"]},
            content_digest=DIGEST,
        )
    )
    await conn.execute(
        insert(TaskGuidelineVersion).values(
            id=scope.guideline_version_id,
            task_id=scope.task_id,
            version_no=1,
            annotator_guideline_text="",
            annotator_guideline_assets=[],
            reviewer_guideline_text="",
            reviewer_guideline_assets=[],
            content_digest=DIGEST,
        )
    )
    await conn.execute(
        insert(TaskMembership).values(
            id=scope.membership_id,
            task_id=scope.task_id,
            user_id=user_id,
            task_role="annotator",
            membership_status="active",
        )
    )
    return scope


async def _write_four_tasks(engine: AsyncEngine, email: str) -> dict[uuid.UUID, uuid.UUID | None]:
    """Write the four tasks of the scenario one revision down and return the expected cycles.

    In order: a draft without a cycle, a task in its dry run with an open cycle, a draft whose
    only cycle was closed, and a completed task with two cycles. The completed task's last
    cycle is written first, so the expected one is not simply the latest row.
    """
    await run_alembic(engine, "downgrade", TARGET_AGREEMENT_REVISION)
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        user = await add_user(db, email=email, plain=None)
    async with engine.begin() as conn:
        untouched = await _insert_task(conn, user.id, "draft")
        running = await _insert_task(conn, user.id, "dry_run_in_progress")
        returned = await _insert_task(conn, user.id, "draft")
        completed = await _insert_task(conn, user.id, "completed")
        rejected = {"closed_at": WHEN, "close_reason": "rejected"}
        open_cycle = cycle_row(running)
        last_cycle = cycle_row(completed, cycle_no=2, closed_at=WHEN, close_reason="completed")
        for row in (
            open_cycle,
            cycle_row(returned, **rejected),
            last_cycle,
            cycle_row(completed, **rejected),
        ):
            await conn.execute(insert(TaskRunCycle), [row])
    return {
        untouched.task_id: None,
        running.task_id: open_cycle["id"],
        returned.task_id: None,
        completed.task_id: last_cycle["id"],
    }


async def _current_cycles(engine: AsyncEngine) -> dict[uuid.UUID, uuid.UUID | None]:
    async with engine.connect() as conn:
        rows = await conn.execute(select(Task.id, Task.current_run_cycle_id))
        return {row.id: row.current_run_cycle_id for row in rows}


async def _other_values(engine: AsyncEngine) -> list[tuple[Any, ...]]:
    async with engine.connect() as conn:
        rows = await conn.execute(select(*OTHER_COLUMNS).order_by(Task.id))
        return [tuple(row) for row in rows]


async def _counts(engine: AsyncEngine) -> dict[str, int]:
    async with engine.connect() as conn:
        return {
            model.__tablename__: (
                await conn.execute(select(func.count()).select_from(model.__table__))
            ).scalar_one()
            for model in KEPT_MODELS
        }


def _plain(index: Any) -> dict[str, Any]:
    """Return a reflected index with its predicate as text, so two readings compare equal."""
    options = {key: str(value) for key, value in index.get("dialect_options", {}).items()}
    return {**index, "dialect_options": options}


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and every constraint and index of every table."""
    inspector = inspect(connection)
    return {
        table: {
            "columns": {
                c["name"]: (str(c["type"]), c["nullable"], c["default"])
                for c in inspector.get_columns(table)
            },
            "constraints": sorted(
                str(item)
                for item in (
                    inspector.get_pk_constraint(table),
                    *inspector.get_foreign_keys(table),
                    *inspector.get_unique_constraints(table),
                    *inspector.get_check_constraints(table),
                    *(_plain(index) for index in inspector.get_indexes(table)),
                )
            ),
        }
        for table in inspector.get_table_names()
    }


async def _read_shapes(engine: AsyncEngine) -> dict[str, Any]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shapes)


async def test_existing_tasks_point_at_their_cycle_after_the_upgrade(
    cycle_engine: AsyncEngine,
) -> None:
    """既有的任務升級後指向自己的發布週期."""
    expected = await _write_four_tasks(cycle_engine, "current-cycle-existing@example.test")
    others = await _other_values(cycle_engine)

    await run_alembic(cycle_engine, "upgrade", CURRENT_CYCLE_REVISION)

    assert await _current_cycles(cycle_engine) == expected
    assert await _other_values(cycle_engine) == others


async def test_stepping_down_with_rows_drops_only_the_column_and_up_fills_it_again(
    cycle_engine: AsyncEngine,
) -> None:
    """有資料時也能還原與再升級."""
    expected = await _write_four_tasks(cycle_engine, "current-cycle-down@example.test")
    before = await _read_shapes(cycle_engine)
    others = await _other_values(cycle_engine)
    counts = await _counts(cycle_engine)
    await run_alembic(cycle_engine, "upgrade", CURRENT_CYCLE_REVISION)
    upgraded = await _read_shapes(cycle_engine)

    await run_alembic(cycle_engine, "downgrade", TARGET_AGREEMENT_REVISION)
    downgraded = await _read_shapes(cycle_engine)
    others_down = await _other_values(cycle_engine)
    counts_down = await _counts(cycle_engine)
    await run_alembic(cycle_engine, "upgrade", CURRENT_CYCLE_REVISION)
    upgraded_again = await _read_shapes(cycle_engine)

    assert upgraded_again == upgraded
    assert counts == {
        "task": 4,
        "task_membership": 4,
        "task_config_version": 4,
        "task_guideline_version": 4,
        "task_run_cycle": 4,
    }
    assert downgraded == before
    assert others_down == others
    assert counts_down == counts
    assert upgraded["task"]["columns"].pop(COLUMN)[1:] == (True, None)
    assert upgraded["task"]["columns"] == before["task"]["columns"]
    assert {t: s for t, s in upgraded.items() if t != "task"} == {
        t: s for t, s in before.items() if t != "task"
    }
    assert set(before["task"]["constraints"]) < set(upgraded["task"]["constraints"])
    assert await _current_cycles(cycle_engine) == expected
    assert await _other_values(cycle_engine) == others


async def test_both_directions_run_in_one_transaction_with_rows(
    cycle_engine: AsyncEngine,
) -> None:
    """The filled column leaves no pending check that would stop a later ``ALTER TABLE task``.

    ``alembic upgrade`` runs every revision in one transaction, and PostgreSQL refuses to
    alter a table while deferred checks on it are still pending.
    """
    expected = await _write_four_tasks(cycle_engine, "current-cycle-one-transaction@example.test")

    def up_down_up(connection: Connection) -> None:
        config = alembic_config(connection)
        command.upgrade(config, CURRENT_CYCLE_REVISION)
        command.downgrade(config, TARGET_AGREEMENT_REVISION)
        command.upgrade(config, CURRENT_CYCLE_REVISION)

    async with cycle_engine.begin() as conn:
        await conn.run_sync(up_down_up)

    assert await _current_cycles(cycle_engine) == expected


async def _point_at(conn: AsyncConnection, task_id: uuid.UUID, cycle_id: uuid.UUID) -> None:
    await conn.execute(update(Task).where(Task.id == task_id).values(current_run_cycle_id=cycle_id))


async def test_a_missing_cycle_is_refused_on_commit(cycle_engine: AsyncEngine) -> None:
    """指不到不存在的發布週期."""
    scope = await write_scope(cycle_engine, "current-cycle-missing@example.test", dataset=True)

    async with cycle_engine.connect() as conn:
        await _point_at(conn, scope.task_id, uuid.uuid4())
        with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
            await conn.commit()
        await conn.rollback()
    assert await _current_cycles(cycle_engine) == {scope.task_id: None}

    cycle = cycle_row(scope)
    async with cycle_engine.begin() as conn:
        await _point_at(conn, scope.task_id, cycle["id"])
        await conn.execute(insert(TaskRunCycle), [cycle])
    assert await _current_cycles(cycle_engine) == {scope.task_id: cycle["id"]}
