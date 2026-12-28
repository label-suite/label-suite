"""Integration tests for the five dataset tables at head (dataset-import task 3.1).

Covers the spec ``database-migration`` scenarios "升到最新後有五張資料集表且沒有資料" and "資料集的
表擋下不合法的值", ``dataset-version`` "版本號要遞增" and the database half of "父版本的限制", and
05-03-S02, S03 and S64. Rows are written with Core ``insert``, so nothing in the application
stands between the write and the constraint. A rejected CHECK is matched by its name, which
both tiers put in the message; a rejected unique key only as ``IntegrityError``, because
SQLite names the columns. Model drift is in ``task/test_task_schema.py``, the revision chain in
``test_dataset_migration.py``, sealed versions in ``test_sealed_immutable.py``.
"""

import uuid
from typing import Any

import pytest
from sqlalchemy import Connection, func, insert, inspect, select, update
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker

from app.core.db import Base
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.task.models import Task
from tests.factories.tasks import add_task
from tests.integration.dataset_rows import (
    DATASET_MODELS,
    DIGEST,
    WHEN,
    batch_row,
    dataset_row,
    item_row,
    private_row,
    version_row,
    write_user,
    write_version,
)

pytestmark = pytest.mark.integration

NAMES: dict[str, set[str]] = {
    "dataset": {"pk_dataset", "fk_dataset_created_by_user_id_users"},
    "dataset_version": {
        "pk_dataset_version",
        "uq_dataset_version_dataset_id_version_no",
        "uq_dataset_version_dataset_id_id",
        "ix_dataset_version_dataset_id_draft",
        "fk_dataset_version_dataset_id_dataset",
        "fk_dataset_version_parent_version",
        "fk_dataset_version_imported_by_user_id_users",
        "ck_dataset_version_version_no_positive",
        "ck_dataset_version_parent_not_self",
        "ck_dataset_version_state_allowed",
        "ck_dataset_version_sealed_fields_together",
    },
    "dataset_import_batch": {
        "pk_dataset_import_batch",
        "uq_dataset_import_batch_version_id_source_ordinal",
        "fk_dataset_import_batch_dataset_version_id_dataset_version",
        "fk_dataset_import_batch_reviewed_by_user_id_users",
        "ck_dataset_import_batch_source_ordinal_positive",
        "ck_dataset_import_batch_source_byte_size_nonnegative",
        "ck_dataset_import_batch_item_count_nonnegative",
        "ck_dataset_import_batch_review_outcome_allowed",
        "ck_dataset_import_batch_review_basis_length",
        "ck_dataset_import_batch_missing_answer_count_nonnegative",
    },
    "dataset_item": {
        "pk_dataset_item",
        "uq_dataset_item_import_batch_id_source_row_no",
        "fk_dataset_item_dataset_import_batch_id_dataset_import_batch",
        "ck_dataset_item_source_row_no_positive",
    },
    "dataset_item_private": {
        "pk_dataset_item_private",
        "fk_dataset_item_private_dataset_item_id_dataset_item",
        "ck_dataset_item_private_declared_split_allowed",
    },
}
"""Every constraint and index name of the five tables, the same on both tiers."""

COLUMNS: dict[str, dict[str, bool]] = {
    "dataset": dict.fromkeys(("id", "created_by_user_id", "created_at"), False),
    "dataset_version": {
        "id": False,
        "dataset_id": False,
        "version_no": False,
        "parent_version_id": True,
        "state": False,
        "content_digest": True,
        "digest_salt": True,
        "created_at": False,
        "imported_by_user_id": False,
        "sealed_at": True,
        "content_deleted_at": True,
    },
    "dataset_import_batch": {
        "id": False,
        "dataset_version_id": False,
        "source_ordinal": False,
        "source_name": False,
        "source_byte_size": False,
        "source_digest": False,
        "source_digest_salt": False,
        "source_ref": False,
        "record_path": False,
        "preprocessing_version": False,
        "item_count": False,
        "classification_manifest": False,
        "content_digests": False,
        "review_outcome": False,
        "review_basis": False,
        "review_evidence": True,
        "reviewed_by_user_id": False,
        "reviewed_at": False,
        "missing_answer_count": False,
        "missing_answer_rows": False,
        "public_column_facts": True,
        "created_at": False,
    },
    "dataset_item": {
        "id": False,
        "dataset_import_batch_id": False,
        "source_row_no": False,
        "public_payload": False,
        "created_at": False,
    },
    "dataset_item_private": {
        "dataset_item_id": False,
        "declared_split": True,
        "hidden_answer": True,
        "protected_payload": True,
        "created_at": False,
    },
}
"""The dictionary's columns and whether each is nullable."""


def _names(connection: Connection, table: str) -> set[str | None]:
    inspector = inspect(connection)
    return {
        inspector.get_pk_constraint(table)["name"],
        *(fk["name"] for fk in inspector.get_foreign_keys(table)),
        *(uq["name"] for uq in inspector.get_unique_constraints(table)),
        *(ck["name"] for ck in inspector.get_check_constraints(table)),
        *(ix["name"] for ix in inspector.get_indexes(table)),
    }


def _delete_rules(connection: Connection) -> set[str | None]:
    inspector = inspect(connection)
    return {
        fk["options"].get("ondelete") for table in NAMES for fk in inspector.get_foreign_keys(table)
    }


async def test_head_has_the_five_empty_tables(dataset_engine: AsyncEngine) -> None:
    """升到最新後有五張資料集表且沒有資料."""
    async with dataset_engine.connect() as conn:
        names = {table: await conn.run_sync(_names, table) for table in NAMES}
        columns = {
            table: {
                column["name"]: column["nullable"]
                for column in await conn.run_sync(lambda c, t=table: inspect(c).get_columns(t))
            }
            for table in NAMES
        }
        delete_rules = await conn.run_sync(_delete_rules)
        counts = [
            await conn.scalar(select(func.count()).select_from(model)) for model in DATASET_MODELS
        ]

    assert names == NAMES
    assert columns == COLUMNS
    assert delete_rules == {"RESTRICT"}
    assert counts == [0] * 5
    assert max(len(name) for table in NAMES.values() for name in table) <= 63


async def _refused(engine: AsyncEngine, model: type[Base], row: dict[str, Any], match: str) -> None:
    with pytest.raises(IntegrityError, match=match):
        async with engine.begin() as conn:
            await conn.execute(insert(model), [row])


UNIQUE = r"(?i)unique"
NOT_NULL = r"(?i)not[- ]null"
NO_STATE = "ck_dataset_version_|a sealed dataset version never changes"
"""The trigger only lets a draft in and looks before the CHECK does."""


@pytest.mark.parametrize(
    ("overrides", "match"),
    [
        ({"version_no": 0}, "ck_dataset_version_version_no_positive"),
        ({"state": "withdrawn"}, NO_STATE),
        ({"content_digest": DIGEST}, "ck_dataset_version_sealed_fields_together"),
        ({"sealed_at": WHEN}, "ck_dataset_version_sealed_fields_together"),
        ({"digest_salt": None}, "ck_dataset_version_sealed_fields_together"),
        ({"imported_by_user_id": None}, NOT_NULL),
        ({"state": "deleted"}, NO_STATE),
        ({"content_deleted_at": WHEN}, "ck_dataset_version_sealed_fields_together"),
    ],
)
async def test_a_bad_version_is_refused(
    dataset_engine: AsyncEngine, overrides: dict[str, Any], match: str
) -> None:
    """資料集的表擋下不合法的值（版本）."""
    user_id = await write_user(dataset_engine, "bad-version@example.test")
    dataset = dataset_row(user_id)
    async with dataset_engine.begin() as conn:
        await conn.execute(insert(Dataset), [dataset])

    await _refused(
        dataset_engine, DatasetVersion, version_row(dataset["id"], user_id, **overrides), match
    )


@pytest.mark.parametrize("missing", ["content_digest", "sealed_at"])
async def test_sealing_without_a_digest_or_a_time_is_refused(
    dataset_engine: AsyncEngine, missing: str
) -> None:
    """已定版而沒有摘要: a version cannot become sealed with half of the sealing fields."""
    user_id = await write_user(dataset_engine, "half-sealed@example.test")
    rows = await write_version(dataset_engine, user_id)
    values = {"state": "sealed", "content_digest": DIGEST, "sealed_at": WHEN} | {missing: None}

    with pytest.raises(IntegrityError, match="ck_dataset_version_sealed_fields_together"):
        async with dataset_engine.begin() as conn:
            await conn.execute(
                update(DatasetVersion).where(DatasetVersion.id == rows.version_id).values(values)
            )


@pytest.mark.parametrize(
    ("overrides", "match"),
    [
        ({"source_ordinal": 0}, "ck_dataset_import_batch_source_ordinal_positive"),
        ({"source_byte_size": -1}, "ck_dataset_import_batch_source_byte_size_nonnegative"),
        ({"item_count": -1}, "ck_dataset_import_batch_item_count_nonnegative"),
        ({"review_outcome": "skipped"}, "ck_dataset_import_batch_review_outcome_allowed"),
        ({"review_basis": ""}, "ck_dataset_import_batch_review_basis_length"),
        ({"missing_answer_count": -1}, "ck_dataset_import_batch_missing_answer_count_nonnegative"),
        ({"source_digest_salt": None}, NOT_NULL),
        ({"classification_manifest": None}, NOT_NULL),
        ({"content_digests": None}, NOT_NULL),
        ({"missing_answer_rows": None}, NOT_NULL),
    ],
)
async def test_a_bad_batch_is_refused(
    dataset_engine: AsyncEngine, overrides: dict[str, Any], match: str
) -> None:
    """資料集的表擋下不合法的值（批次）; ``None`` is SQL ``NULL``, not a JSON ``null``."""
    user_id = await write_user(dataset_engine, "bad-batch@example.test")
    rows = await write_version(dataset_engine, user_id)
    row = batch_row(rows.version_id, user_id, **({"source_ordinal": 2} | overrides))

    await _refused(dataset_engine, DatasetImportBatch, row, match)


async def test_a_review_basis_of_501_characters_is_refused(dataset_engine: AsyncEngine) -> None:
    """500 characters fit; the 501st is refused by the CHECK or by PostgreSQL's length."""
    user_id = await write_user(dataset_engine, "long-basis@example.test")
    rows = await write_version(dataset_engine, user_id)
    async with dataset_engine.begin() as conn:
        fits = batch_row(rows.version_id, user_id, source_ordinal=2, review_basis="審" * 500)
        await conn.execute(insert(DatasetImportBatch), [fits])
    too_long = batch_row(rows.version_id, user_id, source_ordinal=3, review_basis="審" * 501)

    with pytest.raises(DBAPIError, match=r"review_basis_length|too long"):
        async with dataset_engine.begin() as conn:
            await conn.execute(insert(DatasetImportBatch), [too_long])


async def test_a_bad_item_or_private_row_is_refused(dataset_engine: AsyncEngine) -> None:
    """資料集的表擋下不合法的值（項目與受保護紀錄）."""
    user_id = await write_user(dataset_engine, "bad-item@example.test")
    rows = await write_version(dataset_engine, user_id)

    await _refused(
        dataset_engine,
        DatasetItem,
        item_row(rows.batch_id, source_row_no=0),
        "ck_dataset_item_source_row_no_positive",
    )
    await _refused(
        dataset_engine,
        DatasetItem,
        item_row(rows.batch_id, source_row_no=3, public_payload=None),
        NOT_NULL,
    )
    await _refused(
        dataset_engine,
        DatasetItemPrivate,
        private_row(rows.bare_item_id, declared_split="holdout"),
        "ck_dataset_item_private_declared_split_allowed",
    )


async def _count(engine: AsyncEngine, model: type[Base]) -> int | None:
    async with engine.connect() as conn:
        return await conn.scalar(select(func.count()).select_from(model))


async def test_a_row_number_repeats_within_no_batch(dataset_engine: AsyncEngine) -> None:
    """[05-03-S02] 同批次同行序拒絕重複."""
    user_id = await write_user(dataset_engine, "same-row@example.test")
    rows = await write_version(dataset_engine, user_id)
    async with dataset_engine.begin() as conn:
        await conn.execute(insert(DatasetItem), [item_row(rows.batch_id, source_row_no=5)])

    await _refused(dataset_engine, DatasetItem, item_row(rows.batch_id, source_row_no=5), UNIQUE)

    assert await _count(dataset_engine, DatasetItem) == 3


async def test_a_source_order_repeats_within_no_version(dataset_engine: AsyncEngine) -> None:
    """[05-03-S03] 同版本同來源順序拒絕重複."""
    user_id = await write_user(dataset_engine, "same-ordinal@example.test")
    rows = await write_version(dataset_engine, user_id)
    second = batch_row(rows.version_id, user_id, source_ordinal=2)
    async with dataset_engine.begin() as conn:
        await conn.execute(insert(DatasetImportBatch), [second])

    again = batch_row(rows.version_id, user_id, source_ordinal=2)
    await _refused(dataset_engine, DatasetImportBatch, again, UNIQUE)

    assert await _count(dataset_engine, DatasetImportBatch) == 2


async def test_a_version_number_is_used_once_and_a_dataset_has_one_draft(
    dataset_engine: AsyncEngine,
) -> None:
    """版本號要遞增; 第二個草稿版本."""
    user_id = await write_user(dataset_engine, "version-number@example.test")
    first = await write_version(dataset_engine, user_id, sealed=True)
    dataset_id, parent = first.dataset_id, first.version_id
    await write_version(
        dataset_engine,
        user_id,
        dataset_id=dataset_id,
        sealed=True,
        version_no=2,
        parent_version_id=parent,
    )

    # SQLite's insert trigger looks for a sealed row that a REPLACE would delete, so it
    # refuses a repeated number of a sealed version before the unique key does.
    taken = version_row(dataset_id, user_id, version_no=2, parent_version_id=parent)
    await _refused(dataset_engine, DatasetVersion, taken, r"(?i)unique|sealed dataset version")

    async with dataset_engine.begin() as conn:
        await conn.execute(insert(DatasetVersion), [version_row(dataset_id, user_id, version_no=3)])
    await _refused(
        dataset_engine, DatasetVersion, version_row(dataset_id, user_id, version_no=3), UNIQUE
    )
    await _refused(
        dataset_engine, DatasetVersion, version_row(dataset_id, user_id, version_no=4), UNIQUE
    )

    assert await _count(dataset_engine, DatasetVersion) == 3


async def test_a_parent_is_another_version_of_the_same_dataset(
    dataset_engine: AsyncEngine,
) -> None:
    """父版本不得跨資料集、不得是自己: what the database refuses by itself."""
    user_id = await write_user(dataset_engine, "parent@example.test")
    ours = await write_version(dataset_engine, user_id, sealed=True)
    theirs = await write_version(dataset_engine, user_id, sealed=True)
    foreign = version_row(
        ours.dataset_id, user_id, version_no=2, parent_version_id=theirs.version_id
    )
    itself = uuid.uuid4()
    own = version_row(ours.dataset_id, user_id, id=itself, version_no=2, parent_version_id=itself)

    await _refused(dataset_engine, DatasetVersion, foreign, r"(?i)foreign key")
    await _refused(dataset_engine, DatasetVersion, own, "ck_dataset_version_parent_not_self")


async def test_a_version_is_bound_to_one_task_at_most(dataset_engine: AsyncEngine) -> None:
    """[05-03-S64] 一個資料集只給一個任務用: the database half, for one version."""
    user_id = await write_user(dataset_engine, "bind-once@example.test")
    rows = await write_version(dataset_engine, user_id, sealed=True)
    async with async_sessionmaker(dataset_engine, expire_on_commit=False)() as db:
        first = (await add_task(db, created_by=user_id)).id
        second = (await add_task(db, created_by=user_id)).id

    async def bind(task_id: uuid.UUID, version_id: uuid.UUID) -> None:
        async with dataset_engine.begin() as conn:
            await conn.execute(
                update(Task).where(Task.id == task_id).values(dataset_version_id=version_id)
            )

    await bind(first, rows.version_id)
    with pytest.raises(IntegrityError, match=UNIQUE):
        await bind(second, rows.version_id)
    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        await bind(second, uuid.uuid4())

    async with dataset_engine.connect() as conn:
        found = await conn.execute(select(Task.id, Task.dataset_version_id))
        bound = {row.id: row.dataset_version_id for row in found}
    assert bound == {first: rows.version_id, second: None}
