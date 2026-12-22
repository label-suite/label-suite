"""Integration tests for the dataset revision ``a7c3e5190b42`` (dataset-import task 3.2).

Covers the spec ``database-migration`` scenarios "沒有資料集時可以還原與再升級", "有資料集時停止
降級" and the three of "升級時清掉替身產生的回合" on SQLite and PostgreSQL: with tasks
that have no dataset the revision goes down and up
again and leaves every other table, trigger and row as it was; with a dataset the downgrade
stops before it changes anything. Rounds published from the stand-in dataset are deleted on
SQLite; any other round, and any round on PostgreSQL, stops the upgrade. The two tiers behave
differently there by design, so those tests are chosen when they are collected.
The shape of the tables is in
``dataset/test_dataset_schema.py`` and the behaviour of the triggers in
``dataset/test_sealed_immutable.py``.
"""

import logging
import uuid
from collections.abc import AsyncIterator, Iterable
from typing import Any

import pytest
from alembic import command
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, func, insert, inspect, select, table, text, update
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.audit import AuditEvent
from app.modules.task.models import (
    Task,
    TaskMembership,
    TaskRunCycle,
    TaskTrialIaaResult,
)
from tests.conftest import TEST_DATABASE_URL, alembic_config, run_alembic
from tests.integration.annotation_work_rows import (
    ANNOTATION_WORK_TABLES,
    DIGEST,
    WHEN,
    WorkChain,
    write_chain,
    write_scope,
)
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import read_rows, write_user, write_version

pytestmark = pytest.mark.integration

CURRENT_CYCLE_REVISION = "e2c94b7d10a6"
DATASET_REVISION = "a7c3e5190b42"
COLUMN = "dataset_version_id"
ON_SQLITE = TEST_DATABASE_URL is None
LINKS = {
    "task_run_cycle": "fk_task_run_cycle_dataset_version_id_dataset_version",
    "task_run_item": "fk_task_run_item_dataset_item_id_dataset_item",
}
"""The two tables that only get a foreign key, and its name."""
PROTECTED = ("dataset_version", "dataset_import_batch", "dataset_item", "dataset_item_private")
TABLES = {"dataset", *PROTECTED}
POSTGRES_TRIGGERS = {
    f"{t}_{kind}" for t in PROTECTED for kind in ("protect_sealed", "reject_truncate")
}
POSTGRES_FUNCTIONS = {*(f"{t}_protect_sealed" for t in PROTECTED), "dataset_reject_truncate"}
SQLITE_TRIGGERS = {
    f"{t}_protect_sealed_{event}" for t in PROTECTED for event in ("insert", "update", "delete")
}


def test_the_revision_sits_on_the_current_cycle_revision_under_the_head() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(DATASET_REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == CURRENT_CYCLE_REVISION


@pytest.fixture
async def dataset_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty at this revision and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", DATASET_REVISION)
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def _programs(connection: Connection) -> set[str]:
    """Return the names of every trigger, and of every trigger function on PostgreSQL."""
    if connection.dialect.name == "sqlite":
        query = "SELECT name FROM sqlite_master WHERE type = 'trigger'"
    else:
        query = (
            "SELECT tgname FROM pg_trigger WHERE NOT tgisinternal"
            " UNION SELECT proname FROM pg_proc WHERE prorettype = 'trigger'::regtype"
            " AND pronamespace = 'public'::regnamespace"
        )
    return set(connection.execute(text(query)).scalars())


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns, constraints and indexes of every table."""
    inspector = inspect(connection)
    return {
        name: sorted(
            str(part)
            for part in (
                *((c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(name)),
                inspector.get_pk_constraint(name),
                *inspector.get_foreign_keys(name),
                *inspector.get_unique_constraints(name),
                *inspector.get_check_constraints(name),
                *((i["name"], i["column_names"], i["unique"]) for i in inspector.get_indexes(name)),
            )
        )
        for name in inspector.get_table_names()
    }


async def _state(engine: AsyncEngine) -> tuple[dict[str, Any], set[str]]:
    async with engine.connect() as conn:
        return await conn.run_sync(_shapes), await conn.run_sync(_programs)


async def _task_rows(engine: AsyncEngine) -> list[Any]:
    """Return every task and membership without the column of this revision."""
    kept = [column for column in Task.__table__.columns if column.name != COLUMN]
    async with engine.connect() as conn:
        tasks = (await conn.execute(select(*kept))).all()
        return [*tasks, *(await conn.execute(select(TaskMembership.__table__))).all()]


async def test_the_revision_goes_down_and_up_again_without_datasets(
    dataset_engine: AsyncEngine,
) -> None:
    """沒有資料集時可以還原與再升級."""
    await write_scope(dataset_engine, "dataset-down@example.test")
    upgraded = await _state(dataset_engine)
    rows = await _task_rows(dataset_engine)

    await run_alembic(dataset_engine, "downgrade", CURRENT_CYCLE_REVISION)
    shapes, programs = await _state(dataset_engine)
    rows_down = await _task_rows(dataset_engine)
    await run_alembic(dataset_engine, "upgrade", DATASET_REVISION)

    on_sqlite = dataset_engine.dialect.name == "sqlite"
    ours = SQLITE_TRIGGERS if on_sqlite else POSTGRES_TRIGGERS | POSTGRES_FUNCTIONS
    assert upgraded[1] - programs == ours
    assert programs < upgraded[1]
    assert upgraded[0].keys() - shapes.keys() == TABLES
    assert not any(COLUMN in part for part in shapes["task"])
    assert set(shapes["task"]) < set(upgraded[0]["task"])
    for linked, name in LINKS.items():
        extra = set(upgraded[0][linked]) - set(shapes[linked])
        assert set(shapes[linked]) < set(upgraded[0][linked])
        assert len(extra) == 1
        assert name in extra.pop()
    changed = TABLES | {"task"} | LINKS.keys()
    assert {t: s for t, s in shapes.items() if t not in changed} == {
        t: s for t, s in upgraded[0].items() if t not in changed
    }
    assert rows_down == rows
    assert await _state(dataset_engine) == upgraded
    assert await _task_rows(dataset_engine) == rows
    async with dataset_engine.connect() as conn:
        assert (await conn.execute(select(Task.dataset_version_id))).scalars().all() == [None]


async def test_both_directions_run_in_one_transaction_with_tasks(
    dataset_engine: AsyncEngine,
) -> None:
    """``alembic upgrade`` runs every revision in one transaction, from any older one."""
    await write_scope(dataset_engine, "dataset-one-transaction@example.test")
    upgraded = await _state(dataset_engine)

    def down_up(connection: Connection) -> None:
        config = alembic_config(connection)
        command.downgrade(config, "8d09a515c4bb")
        command.upgrade(config, DATASET_REVISION)

    async with dataset_engine.begin() as conn:
        await conn.run_sync(down_up)

    assert await _state(dataset_engine) == upgraded


async def test_the_downgrade_stops_when_there_is_a_dataset(dataset_engine: AsyncEngine) -> None:
    """有資料集時停止降級, from the head: the later revisions are not taken back either."""
    await run_alembic(dataset_engine, "upgrade", "head")
    user_id: uuid.UUID = await write_user(dataset_engine, "dataset-kept@example.test")
    await write_version(dataset_engine, user_id, sealed=True)
    before = await _state(dataset_engine)
    rows = await read_rows(dataset_engine)

    with pytest.raises(
        RuntimeError, match=r"there are 1 dataset\(s\).*sealed versions must be kept"
    ):
        await run_alembic(dataset_engine, "downgrade", CURRENT_CYCLE_REVISION)

    assert await _state(dataset_engine) == before
    assert await read_rows(dataset_engine) == rows
    async with dataset_engine.connect() as conn:
        version = await conn.scalar(text("SELECT version_num FROM alembic_version"))
    assert version == ScriptDirectory.from_config(alembic_config()).get_current_head()


ROUND_TABLES = ANNOTATION_WORK_TABLES | {"task_trial_iaa_result"}
CLEARED = {"status", "current_run_cycle_id", COLUMN}
KEPT_TABLES = (
    "users",
    "task_config_version",
    "task_guideline_version",
    "task_membership",
    "audit_events",
)


async def _publish(engine: AsyncEngine, email: str, status: str) -> WorkChain:
    """Write a task with a round of the stand-in, as the revision below left it."""
    chain = await write_chain(engine, email)
    async with engine.begin() as conn:
        await conn.execute(
            update(Task)
            .where(Task.id == chain.scope.task_id)
            .values(status=status, current_run_cycle_id=chain.cycle_id, updated_at=WHEN)
        )
        await conn.execute(
            insert(TaskTrialIaaResult),
            [
                {
                    "trial_round_id": chain.trial_round_id,
                    "result_schema_version": 1,
                    "algorithm_version": "stand-in/1",
                    "input_digest": DIGEST,
                    "result_payload": {"per_output": []},
                    "computed_at": WHEN,
                }
            ],
        )
    return chain


async def _all_rows(engine: AsyncEngine, tables: Iterable[str]) -> dict[str, list[str]]:
    """Return every row of ``tables`` as text."""
    async with engine.connect() as conn:
        return {
            name: sorted(
                str(tuple(row))
                for row in await conn.execute(select(text("*")).select_from(table(name)))
            )
            for name in tables
        }


async def _counts(engine: AsyncEngine) -> set[int]:
    async with engine.connect() as conn:
        return {
            (await conn.execute(select(func.count()).select_from(table(name)))).scalar_one()
            for name in ROUND_TABLES
        }


async def _assert_the_upgrade_stops(engine: AsyncEngine, match: str) -> None:
    """Upgrade, expect the refusal, and find schema, rows and revision unchanged."""
    before = await _state(engine)
    tables = (*KEPT_TABLES, "task", *ROUND_TABLES, "alembic_version")
    rows = await _all_rows(engine, tables)

    with pytest.raises(RuntimeError, match=match):
        await run_alembic(engine, "upgrade", DATASET_REVISION)

    assert await _state(engine) == before
    assert await _all_rows(engine, tables) == rows
    assert rows["alembic_version"] == [f"('{CURRENT_CYCLE_REVISION}',)"]


if ON_SQLITE:

    async def test_the_upgrade_clears_the_rounds_of_the_stand_in(
        dataset_engine: AsyncEngine, caplog: pytest.LogCaptureFixture
    ) -> None:
        """Lite 層清掉替身的回合."""
        await run_alembic(dataset_engine, "downgrade", CURRENT_CYCLE_REVISION)
        await _publish(dataset_engine, "stand-in-trial@example.test", "dry_run_in_progress")
        await _publish(dataset_engine, "stand-in-official@example.test", "official_run_in_progress")
        await write_scope(dataset_engine, "stand-in-draft@example.test")
        async with dataset_engine.begin() as conn:
            await conn.execute(
                insert(AuditEvent).values(
                    actor_role="system",
                    action="task.status_changed",
                    target_type="task",
                    target_id="made-up",
                    payload_summary={},
                    occurred_at=WHEN,
                )
            )
        kept = await _all_rows(dataset_engine, KEPT_TABLES)
        tasks = [column for column in Task.__table__.columns if column.name not in CLEARED]
        async with dataset_engine.connect() as conn:
            before = (await conn.execute(select(*tasks).order_by(Task.id))).all()
        assert await _counts(dataset_engine) == {2}

        with caplog.at_level(logging.INFO, logger="alembic"):
            await run_alembic(dataset_engine, "upgrade", DATASET_REVISION)

        assert await _counts(dataset_engine) == {0}
        assert await _all_rows(dataset_engine, KEPT_TABLES) == kept
        async with dataset_engine.connect() as conn:
            assert (await conn.execute(select(*tasks).order_by(Task.id))).all() == before
            states = await conn.execute(select(Task.status, Task.current_run_cycle_id))
            assert [tuple(row) for row in states] == [("draft", None)] * 3
        assert (
            "deleted 2 publication cycle(s) of the stand-in dataset; 2 task(s) are drafts again"
            in caplog.messages
        )

    async def test_an_unknown_round_stops_the_upgrade(dataset_engine: AsyncEngine) -> None:
        """有認不出來的回合時停止升級."""
        await run_alembic(dataset_engine, "downgrade", CURRENT_CYCLE_REVISION)
        await _publish(dataset_engine, "known-round@example.test", "dry_run_in_progress")
        unknown = await _publish(
            dataset_engine, "unknown-round@example.test", "dry_run_in_progress"
        )
        async with dataset_engine.begin() as conn:
            await conn.execute(
                update(TaskRunCycle)
                .where(TaskRunCycle.id == unknown.cycle_id)
                .values(dataset_version_id=uuid.uuid4())
            )

        await _assert_the_upgrade_stops(
            dataset_engine, r"1 of 2 publication cycle\(s\) were not made by the stand-in"
        )

else:

    async def test_any_round_stops_the_upgrade_on_postgresql(dataset_engine: AsyncEngine) -> None:
        """正式層有回合時停止升級, even one that looks like the stand-in's."""
        await run_alembic(dataset_engine, "downgrade", CURRENT_CYCLE_REVISION)
        await _publish(dataset_engine, "postgres-round@example.test", "dry_run_in_progress")

        await _assert_the_upgrade_stops(dataset_engine, r"there are 1 publication cycle\(s\)")
