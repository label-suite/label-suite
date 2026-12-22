"""Integration tests for the trial IAA result revision ``45b142204bb3`` (iaa design D2).

Covers the five scenarios of the spec ``database-migration`` requirement "試標 IAA 結果表在兩種
資料庫上可升可降", and that the revision is the only head and sits on the reviewer
dataset-cell data fix. The model side of the names and the JSON type is in
``tests/unit/task/test_trial_iaa_result_model.py``.

Rows are written with Core ``insert`` so nothing in the application stands between the write
and the constraint. PostgreSQL runs share one database, so every test starts with
``downgrade base`` and ends with the rows deleted and ``upgrade head``.
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, delete, func, insert, inspect, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import TaskTrialIaaResult, TaskTrialRound
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import (
    DIGEST,
    WHEN,
    WorkChain,
    trial_round_row,
    write_chain,
)
from tests.integration.conftest import clear_accounts
from tests.integration.dataset_rows import DATASET_TABLES

pytestmark = pytest.mark.integration

REVIEWER_DATASET_REVISION = "cb38db9c3dd0"
TRIAL_IAA_REVISION = "45b142204bb3"
TARGET_AGREEMENT_REVISION = "8d09a515c4bb"
LATER_TASK_COLUMNS = frozenset(
    {"target_agreement_overrides", "current_run_cycle_id", "dataset_version_id"}
)
LATER_TASK_NAMES = {
    "fk_task_current_run_cycle_id_task_run_cycle",
    "fk_task_dataset_version_id_dataset_version",
    "uq_task_dataset_version_id",
}
TABLE = "task_trial_iaa_result"
COLUMNS = [
    "trial_round_id",
    "result_schema_version",
    "algorithm_version",
    "input_digest",
    "result_payload",
    "computed_at",
]
CONSTRAINT_NAMES = {
    "pk_task_trial_iaa_result",
    "fk_task_trial_iaa_result_trial_round_id_task_trial_round",
    "ck_task_trial_iaa_result_result_schema_version_positive",
}


def test_the_revision_sits_on_the_reviewer_dataset_fix_under_the_head() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(TRIAL_IAA_REVISION)

    assert script.get_revision(TARGET_AGREEMENT_REVISION) is not None
    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == REVIEWER_DATASET_REVISION


@pytest.fixture
async def iaa_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


def result_row(trial_round_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return a complete, valid result of the round."""
    return {
        "trial_round_id": trial_round_id,
        "result_schema_version": 1,
        "algorithm_version": "stand-in/1",
        "input_digest": DIGEST,
        "result_payload": {"per_output": []},
        "computed_at": WHEN,
    } | overrides


async def _write_result(engine: AsyncEngine, row: dict[str, Any]) -> None:
    async with engine.begin() as conn:
        await conn.execute(insert(TaskTrialIaaResult), [row])


async def _write_done_round(engine: AsyncEngine, email: str) -> WorkChain:
    """Write one row of every annotation work table, its round done and with a result."""
    chain = await write_chain(engine, email)
    async with engine.begin() as conn:
        await conn.execute(
            update(TaskTrialRound)
            .where(TaskTrialRound.id == chain.trial_round_id)
            .values(iaa_computation_status="done", completed_at=WHEN)
        )
    await _write_result(engine, result_row(chain.trial_round_id))
    return chain


async def _write_second_round(engine: AsyncEngine, chain: WorkChain) -> uuid.UUID:
    """Write a second round of the cycle, without a run or a result, and return its id."""
    row = trial_round_row(
        chain.scope,
        chain.cycle_id,
        round_no=2,
        prior_round_findings="findings",
        no_change_reason="reason",
    )
    async with engine.begin() as conn:
        await conn.execute(insert(TaskTrialRound), [row])
    return uuid.UUID(str(row["id"]))


async def _result_rounds(engine: AsyncEngine) -> set[uuid.UUID]:
    """Return the rounds that have a result."""
    async with engine.connect() as conn:
        return set((await conn.execute(select(TaskTrialIaaResult.trial_round_id))).scalars())


def _names(connection: Connection, table: str) -> set[str | None]:
    """Return the name of every constraint and index of ``table``; ``None`` when unnamed."""
    inspector = inspect(connection)
    items: list[Any] = [
        inspector.get_pk_constraint(table),
        *inspector.get_foreign_keys(table),
        *inspector.get_unique_constraints(table),
        *inspector.get_check_constraints(table),
        *inspector.get_indexes(table),
    ]
    return {item["name"] for item in items}


def _shapes(connection: Connection) -> dict[str, Any]:
    """Return the columns and the constraint and index names of every table."""
    inspector = inspect(connection)
    return {
        table: (
            [(c["name"], str(c["type"]), c["nullable"]) for c in inspector.get_columns(table)],
            _names(connection, table),
        )
        for table in inspector.get_table_names()
    }


async def test_head_adds_the_empty_table_with_six_required_columns(
    iaa_engine: AsyncEngine,
) -> None:
    """升到最新後有試標 IAA 結果表且沒有資料."""
    await run_alembic(iaa_engine, "downgrade", REVIEWER_DATASET_REVISION)
    async with iaa_engine.connect() as conn:
        before = await conn.run_sync(_shapes)
    await run_alembic(iaa_engine, "upgrade", TRIAL_IAA_REVISION)
    async with iaa_engine.connect() as conn:
        after = await conn.run_sync(_shapes)
        rows = (
            await conn.execute(select(func.count()).select_from(TaskTrialIaaResult))
        ).scalar_one()

    assert TABLE not in before
    columns, _ = after.pop(TABLE)
    assert [name for name, _, _ in columns] == COLUMNS
    assert [name for name, _, nullable in columns if nullable] == []
    assert rows == 0
    assert after == before


async def test_the_table_carries_the_same_constraint_names_on_both_tiers(
    iaa_engine: AsyncEngine,
) -> None:
    """試標 IAA 結果表的約束名稱在兩種資料庫相同.

    Each tier is compared with one fixed set, so passing on both means the sets are equal.
    """
    async with iaa_engine.connect() as conn:
        names = await conn.run_sync(_names, TABLE)

    assert names == CONSTRAINT_NAMES


async def test_stepping_down_with_a_result_drops_only_the_table_and_up_restores_it_empty(
    iaa_engine: AsyncEngine,
) -> None:
    """有結果時也能還原與再升級."""
    chain = await _write_done_round(iaa_engine, "trial-iaa-migration@example.test")
    async with iaa_engine.connect() as conn:
        before = await conn.run_sync(_shapes)
    written = await _result_rounds(iaa_engine)

    await run_alembic(iaa_engine, "downgrade", REVIEWER_DATASET_REVISION)
    async with iaa_engine.connect() as conn:
        downgraded = await conn.run_sync(_shapes)
        status = (
            await conn.execute(
                select(TaskTrialRound.iaa_computation_status).where(
                    TaskTrialRound.id == chain.trial_round_id
                )
            )
        ).scalar_one()

    await run_alembic(iaa_engine, "upgrade", TRIAL_IAA_REVISION)
    async with iaa_engine.connect() as conn:
        again = await conn.run_sync(_shapes)

    assert written == {chain.trial_round_id}
    # The columns of the later revisions are not part of this revision's round trip.
    task_columns, task_names = before["task"]
    without_column = {t: shape for t, shape in before.items() if t not in DATASET_TABLES} | {
        "task": (
            [column for column in task_columns if column[0] not in LATER_TASK_COLUMNS],
            task_names - LATER_TASK_NAMES,
        )
    }
    assert downgraded == {t: shape for t, shape in without_column.items() if t != TABLE}
    assert status == "done"
    assert again == without_column
    assert await _result_rounds(iaa_engine) == set()


async def test_the_table_rejects_invalid_values(iaa_engine: AsyncEngine) -> None:
    """結果表擋下不合法的值: four direct writes, each rejected by its own constraint."""
    chain = await _write_done_round(iaa_engine, "trial-iaa-rejects@example.test")
    second_id = await _write_second_round(iaa_engine, chain)

    with pytest.raises(IntegrityError, match=r"(?i)unique"):
        await _write_result(iaa_engine, result_row(chain.trial_round_id))
    with pytest.raises(IntegrityError, match="result_schema_version_positive"):
        await _write_result(iaa_engine, result_row(second_id, result_schema_version=0))
    with pytest.raises(IntegrityError, match=r"(?i)not[- ]null") as none_payload:
        await _write_result(iaa_engine, result_row(second_id, result_payload=None))
    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        await _write_result(iaa_engine, result_row(uuid.uuid4()))

    assert "result_payload" in str(none_payload.value.orig)
    assert await _result_rounds(iaa_engine) == {chain.trial_round_id}

    # The same round accepts a valid row, so the rejections came from the overridden values.
    await _write_result(iaa_engine, result_row(second_id))


async def test_deleting_a_round_deletes_its_result_only(iaa_engine: AsyncEngine) -> None:
    """刪除試標回合時一併刪除結果."""
    chain = await _write_done_round(iaa_engine, "trial-iaa-cascade@example.test")
    second_id = await _write_second_round(iaa_engine, chain)
    await _write_result(iaa_engine, result_row(second_id))

    async with iaa_engine.begin() as conn:
        await conn.execute(delete(TaskTrialRound).where(TaskTrialRound.id == second_id))
    async with iaa_engine.connect() as conn:
        rounds = set((await conn.execute(select(TaskTrialRound.id))).scalars())

    assert rounds == {chain.trial_round_id}
    assert await _result_rounds(iaa_engine) == {chain.trial_round_id}
