"""Integration tests for the nine annotation work tables at head (submission-tables D2–D3b).

Covers the spec ``database-migration`` scenarios "升到最新後有九張標記作業表且沒有資料",
"九張表的約束名稱在兩種資料庫相同", "一個指派名額至多一份沒有作廢的標記紀錄" and "一個任務至多一個
未關閉的發布週期". "九張表擋下不合法的值" is in ``test_annotation_work_checks.py``, the revision
chain and the round trip in ``tests/integration/test_annotation_work_migration.py``, the model
drift in ``test_task_schema.py``.

Rows are written with Core ``insert`` so nothing in the application stands between the
write and the constraint. A rejected CHECK is matched by its name, which both tiers put in
the message; a rejected unique key only as ``IntegrityError``, because SQLite names the
columns, not the constraint. Every test runs on ``work_engine`` (``conftest.py``): an empty
head before and after.
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import Connection, func, insert, inspect, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import (
    AnnotationRecord,
    TaskRunCycle,
    TaskRunItem,
)
from tests.conftest import run_alembic
from tests.integration.annotation_work_rows import (
    ANNOTATION_WORK_MODELS,
    ANNOTATION_WORK_TABLES,
    WHEN,
    cycle_row,
    record_row,
    write_chain,
    write_scope,
)

pytestmark = pytest.mark.integration

TASK_MEMBER_REVISION = "5fc62f3609c4"
TRIAL_IAA_REVISION = "45b142204bb3"

TRIAL_IAA_TABLE = "task_trial_iaa_result"
"""A later revision's table (``45b142204bb3``), also created on the way to head."""

CONSTRAINT_NAMES: dict[str, set[str]] = {
    "task_run_cycle": {
        "pk_task_run_cycle",
        "uq_task_run_cycle_task_id_id",
        "uq_task_run_cycle_task_id_cycle_no",
        "ix_task_run_cycle_task_id_open",
        "fk_task_run_cycle_task_id_task",
        "fk_task_run_cycle_config_version",
        "fk_task_run_cycle_dataset_version_id_dataset_version",
        "ck_task_run_cycle_cycle_no_positive",
        "ck_task_run_cycle_closed_pair",
        "ck_task_run_cycle_close_reason_allowed",
    },
    "task_trial_round": {
        "pk_task_trial_round",
        "uq_task_trial_round_task_id_id",
        "uq_task_trial_round_cycle_id_round_no",
        "fk_task_trial_round_task_run_cycle",
        "fk_task_trial_round_guideline_version",
        "fk_task_trial_round_created_by_user_id_users",
        "ck_task_trial_round_round_no_positive",
        "ck_task_trial_round_sampling_value_positive",
        "ck_task_trial_round_prior_findings_required",
        "ck_task_trial_round_guideline_change_required",
        "ck_task_trial_round_iaa_status_allowed",
    },
    "task_sample_snapshot": {
        "pk_task_sample_snapshot",
        "fk_task_sample_snapshot_task_run_cycle_id_task_run_cycle",
        "fk_task_sample_snapshot_locked_by_user_id_users",
        "ck_task_sample_snapshot_requested_sampling_value_positive",
        "ck_task_sample_snapshot_min_annotators_minimum",
    },
    "task_run": {
        "pk_task_run",
        "uq_task_run_task_id_id",
        "uq_task_run_id_cycle_id",
        "uq_task_run_sample_snapshot_id",
        "uq_task_run_trial_round_id_publication_key",
        "ix_task_run_task_id_official_publication_key",
        "ix_task_run_task_id_official",
        "fk_task_run_task_run_cycle",
        "fk_task_run_task_trial_round",
        "fk_task_run_guideline_version",
        "fk_task_run_sample_snapshot_id_task_sample_snapshot",
        "fk_task_run_created_by_user_id_users",
        "ck_task_run_run_type_allowed",
        "ck_task_run_official_without_round",
        "ck_task_run_item_count_positive",
    },
    "task_run_item": {
        "pk_task_run_item",
        "uq_task_run_item_cycle_id_dataset_item_id",
        "uq_task_run_item_run_id_list_position",
        "ix_task_run_item_dataset_item_id",
        "fk_task_run_item_task_run_id_task_run",
        "fk_task_run_item_task_run_cycle",
        "fk_task_run_item_dataset_item_id_dataset_item",
        "ck_task_run_item_list_position_positive",
    },
    "task_annotation_assignment": {
        "pk_task_annotation_assignment",
        "uq_task_annotation_assignment_task_id_run_id_id",
        "uq_task_annotation_assignment_run_id_item_id_slot_no",
        "ix_task_annotation_assignment_task_id_assignee",
        "fk_task_annotation_assignment_task_run",
        "fk_task_annotation_assignment_task_run_item",
        "fk_task_annotation_assignment_assignee",
        "ck_task_annotation_assignment_slot_no_positive",
    },
    "submission": {
        "pk_submission",
        "uq_submission_task_id_id",
        "uq_submission_task_run_id_idempotency_key",
        "fk_submission_task_run",
        "fk_submission_submitted_by_membership",
        "ck_submission_status_allowed",
        "ck_submission_failed_has_code",
        "ck_submission_finished_has_time",
    },
    "annotation_record": {
        "pk_annotation_record",
        "ix_annotation_record_run_assignment_not_abandoned",
        "ix_annotation_record_task_id_author_status",
        "fk_annotation_record_assignment",
        "fk_annotation_record_author_membership",
        "ck_annotation_record_version_positive",
        "ck_annotation_record_status_allowed",
        "ck_annotation_record_submitted_has_time",
        "ck_annotation_record_abandoned_has_time",
    },
    "annotation_history_event": {
        "pk_annotation_history_event",
        "uq_annotation_history_event_run_assignment_event_no",
        "ix_annotation_history_event_occurred_at",
        "ix_annotation_history_event_account_session_id",
        "ix_annotation_history_event_assignment_actor_event_no",
        "fk_annotation_history_event_assignment",
        "fk_annotation_history_event_actor_membership",
        "fk_annotation_history_event_account_session",
        "ck_annotation_history_event_event_no_positive",
        "ck_annotation_history_event_action_allowed",
        "ck_annotation_history_event_snapshot_for_answer_changes",
        "ck_annotation_history_event_one_source_at_most",
        "ck_annotation_history_event_lead_time_nonnegative",
    },
}
"""The names the spec lists for each of the nine tables."""


def _constraint_names(connection: Connection, table: str) -> set[str]:
    inspector = inspect(connection)
    names: set[str | None] = {inspector.get_pk_constraint(table)["name"]}
    names |= {fk["name"] for fk in inspector.get_foreign_keys(table)}
    names |= {uq["name"] for uq in inspector.get_unique_constraints(table)}
    names |= {ck["name"] for ck in inspector.get_check_constraints(table)}
    names |= {ix["name"] for ix in inspector.get_indexes(table)}
    assert None not in names, f"{table} has an unnamed constraint or index"
    return {name for name in names if name is not None}


def _shape(connection: Connection, tables: set[str]) -> dict[str, Any]:
    """Read the columns and every constraint and index name of ``tables``."""
    inspector = inspect(connection)
    return {
        name: {
            "columns": [
                (col["name"], str(col["type"]), col["nullable"])
                for col in inspector.get_columns(name)
            ],
            "names": _constraint_names(connection, name),
        }
        for name in sorted(tables)
    }


def _table_names(connection: Connection) -> set[str]:
    return set(inspect(connection).get_table_names())


def _dataset_columns(connection: Connection) -> dict[str, Any]:
    """Read the nullability and foreign keys of the two dataset columns."""
    inspector = inspect(connection)

    def nullable(table: str, column: str) -> bool:
        return next(c["nullable"] for c in inspector.get_columns(table) if c["name"] == column)

    def has_fk(table: str, column: str) -> bool:
        return any(column in fk["constrained_columns"] for fk in inspector.get_foreign_keys(table))

    return {
        "cycle_dataset_version_nullable": nullable("task_run_cycle", "dataset_version_id"),
        "cycle_dataset_version_fk": has_fk("task_run_cycle", "dataset_version_id"),
        "item_dataset_item_nullable": nullable("task_run_item", "dataset_item_id"),
        "item_dataset_item_fk": has_fk("task_run_item", "dataset_item_id"),
    }


async def test_head_has_the_nine_empty_tables_and_leaves_the_others_unchanged(
    work_engine: AsyncEngine,
) -> None:
    """升到最新後有九張標記作業表且沒有資料."""
    await run_alembic(work_engine, "downgrade", TASK_MEMBER_REVISION)
    async with work_engine.connect() as conn:
        existing = await conn.run_sync(_table_names)
        before = await conn.run_sync(_shape, existing)
    await run_alembic(work_engine, "upgrade", TRIAL_IAA_REVISION)
    async with work_engine.connect() as conn:
        tables = await conn.run_sync(_table_names)
        after = await conn.run_sync(_shape, existing)
        dataset = await conn.run_sync(_dataset_columns)
        counts = {
            model.__tablename__: (
                await conn.execute(select(func.count()).select_from(model))
            ).scalar_one()
            for model in ANNOTATION_WORK_MODELS
        }

    assert tables == existing | ANNOTATION_WORK_TABLES | {TRIAL_IAA_TABLE}
    assert not existing & ANNOTATION_WORK_TABLES
    assert after == before
    assert counts == dict.fromkeys(ANNOTATION_WORK_TABLES, 0)
    assert dataset["cycle_dataset_version_nullable"] is False
    assert dataset["cycle_dataset_version_fk"] is False
    assert dataset["item_dataset_item_nullable"] is False
    assert dataset["item_dataset_item_fk"] is False


async def test_the_nine_tables_carry_the_same_constraint_names_on_both_tiers(
    work_engine: AsyncEngine,
) -> None:
    """九張表的約束名稱在兩種資料庫相同.

    Each tier is compared with one fixed set, so passing on both means the sets are equal.
    """
    async with work_engine.connect() as conn:
        names = {table: await conn.run_sync(_constraint_names, table) for table in CONSTRAINT_NAMES}

    every_name = [name for table_names in names.values() for name in table_names]
    assert names == CONSTRAINT_NAMES
    assert len(every_name) == len(set(every_name))
    assert max(len(name) for name in every_name) <= 63


async def _record_statuses(engine: AsyncEngine, assignment_id: uuid.UUID) -> list[str]:
    async with engine.connect() as conn:
        rows = await conn.execute(
            select(AnnotationRecord.status)
            .where(AnnotationRecord.assignment_id == assignment_id)
            .order_by(AnnotationRecord.status)
        )
        return list(rows.scalars())


async def test_a_slot_holds_at_most_one_record_that_is_not_abandoned(
    work_engine: AsyncEngine,
) -> None:
    """一個指派名額至多一份沒有作廢的標記紀錄."""
    chain = await write_chain(work_engine, "one-live-record@example.test", dataset=True)
    scope, run_id, slot = chain.scope, chain.run_id, chain.assignment_id

    with pytest.raises(IntegrityError):
        async with work_engine.begin() as conn:
            await conn.execute(insert(AnnotationRecord), [record_row(scope, run_id, slot)])

    async def abandon(record_id: uuid.UUID) -> None:
        async with work_engine.begin() as conn:
            await conn.execute(
                update(AnnotationRecord)
                .where(AnnotationRecord.id == record_id)
                .values(status="abandoned", abandoned_at=WHEN)
            )

    await abandon(chain.record_id)
    second = record_row(scope, run_id, slot)
    async with work_engine.begin() as conn:
        await conn.execute(insert(AnnotationRecord), [second])
    await abandon(second["id"])
    async with work_engine.begin() as conn:
        await conn.execute(
            insert(AnnotationRecord),
            [record_row(scope, run_id, slot, status="submitted", submitted_at=WHEN)],
        )

    assert await _record_statuses(work_engine, slot) == ["abandoned", "abandoned", "submitted"]


async def test_a_task_has_at_most_one_open_cycle(work_engine: AsyncEngine) -> None:
    """一個任務至多一個未關閉的發布週期."""
    scope = await write_scope(work_engine, "one-open-cycle@example.test", dataset=True)
    first = cycle_row(scope)
    async with work_engine.begin() as conn:
        await conn.execute(insert(TaskRunCycle), [first])

    with pytest.raises(IntegrityError):
        async with work_engine.begin() as conn:
            await conn.execute(insert(TaskRunCycle), [cycle_row(scope, cycle_no=2)])

    async with work_engine.begin() as conn:
        await conn.execute(
            update(TaskRunCycle)
            .where(TaskRunCycle.id == first["id"])
            .values(closed_at=WHEN, close_reason="rejected")
        )
        await conn.execute(insert(TaskRunCycle), [cycle_row(scope, cycle_no=2)])
    async with work_engine.connect() as conn:
        open_cycles = (
            await conn.execute(
                select(func.count()).where(
                    TaskRunCycle.task_id == scope.task_id, TaskRunCycle.closed_at.is_(None)
                )
            )
        ).scalar_one()

    assert open_cycles == 1


async def test_a_run_points_at_a_real_version_and_real_items(work_engine: AsyncEngine) -> None:
    """回合指向真實的版本與項目: the foreign keys to the dataset tables, both ways."""
    chain = await write_chain(work_engine, "real-dataset@example.test", dataset=True)
    scope = chain.scope
    foreign_key = r"(?i)foreign key"
    unknown = {
        "task_run_id": chain.run_id,
        "dataset_item_id": uuid.uuid4(),
        "task_run_cycle_id": chain.cycle_id,
        "list_position": 2,
    }
    closed = {"cycle_no": 2, "closed_at": WHEN, "close_reason": "rejected"}

    with pytest.raises(IntegrityError, match=foreign_key):
        async with work_engine.begin() as conn:
            row = cycle_row(scope, dataset_version_id=uuid.uuid4(), **closed)
            await conn.execute(insert(TaskRunCycle), [row])
    with pytest.raises(IntegrityError, match=foreign_key):
        async with work_engine.begin() as conn:
            await conn.execute(insert(TaskRunItem), [unknown])

    async with work_engine.connect() as conn:
        rules = await conn.run_sync(_dataset_delete_rules)
    assert rules == {
        ("task_run_cycle", "dataset_version_id", "dataset_version", "id", "RESTRICT"),
        ("task_run_item", "dataset_item_id", "dataset_item", "id", "RESTRICT"),
    }


def _dataset_delete_rules(connection: Connection) -> set[tuple[str, ...]]:
    inspector = inspect(connection)
    return {
        (
            table,
            *fk["constrained_columns"],
            fk["referred_table"],
            *fk["referred_columns"],
            str(fk["options"].get("ondelete")),
        )
        for table in ("task_run_cycle", "task_run_item")
        for fk in inspector.get_foreign_keys(table)
        if fk["referred_table"].startswith("dataset")
    }
