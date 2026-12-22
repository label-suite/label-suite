"""Integration tests that a sealed dataset version can never change (dataset-import D5).

Covers 05-03-S37 and S39: every row of the system design's trigger table on both tiers, with
raw statements that go around the application. The cases differ by tier (only SQLite replaces
rows, only PostgreSQL truncates), so they are chosen when the tests are collected and nothing
is skipped. Each refusal is matched by the triggers' own message: a foreign key or a CHECK
that happens to refuse the same statement would not prove the protection. The PostgreSQL
races are in ``test_sealed_races.py``.
"""

import uuid
from collections.abc import Callable
from typing import Any

import pytest
from sqlalchemy import (
    Executable,
    Integer,
    column,
    delete,
    insert,
    literal_column,
    select,
    table,
    text,
    update,
)
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import Base
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from tests.conftest import TEST_DATABASE_URL
from tests.integration.dataset_rows import (
    WHEN,
    DatasetRows,
    batch_row,
    item_row,
    private_row,
    read_rows,
    seal,
    version_row,
    write_user,
    write_version,
)

pytestmark = pytest.mark.integration

ON_SQLITE = TEST_DATABASE_URL is None
REFUSED = (
    r"sealed dataset version never changes|dataset rows never change their identifier or parent"
)
UNIQUE = r"(?i)unique"
OTHER_ID = uuid.UUID(int=1)
OTHER_TEXT = "b" * 64
LATER = WHEN.replace(year=2027)

type Case = Callable[[DatasetRows, DatasetRows], Executable]
"""Builds one statement from the sealed rows and the rows of a draft of another dataset."""

CHANGES: dict[type[Base], dict[str, Any]] = {
    DatasetVersion: {
        "id": OTHER_ID,
        "dataset_id": OTHER_ID,
        "version_no": 9,
        "parent_version_id": OTHER_ID,
        "state": "draft",
        "content_digest": OTHER_TEXT,
        "digest_salt": OTHER_TEXT,
        "created_at": LATER,
        "sealed_at": LATER,
    },
    DatasetImportBatch: {
        "id": OTHER_ID,
        "dataset_version_id": OTHER_ID,
        "source_ordinal": 9,
        "source_name": "other.json",
        "source_byte_size": 9,
        "source_digest": OTHER_TEXT,
        "source_digest_salt": OTHER_TEXT,
        "source_ref": "other",
        "record_path": "/other",
        "preprocessing_version": "9",
        "item_count": 9,
        "classification_manifest": {"public": []},
        "content_digests": {},
        "review_outcome": "deidentified_before_upload",
        "review_basis": "Other.",
        "review_evidence": {"filename": "other"},
        "reviewed_by_user_id": OTHER_ID,
        "reviewed_at": LATER,
        "missing_answer_count": 9,
        "missing_answer_rows": [9],
        "created_at": LATER,
    },
    DatasetItem: {
        "id": OTHER_ID,
        "dataset_import_batch_id": OTHER_ID,
        "source_row_no": 9,
        "public_payload": {"text": "other"},
        "created_at": LATER,
    },
    DatasetItemPrivate: {
        "dataset_item_id": OTHER_ID,
        "declared_split": "train",
        "hidden_answer": {"label": "other"},
        "protected_payload": {"note": "other"},
        "created_at": LATER,
    },
}
"""Another value for every column of the four protected tables."""


def _own(model: type[Base], rows: DatasetRows) -> Any:
    """Return the condition that picks the version's own row of ``model``."""
    if model is DatasetVersion:
        return DatasetVersion.id == rows.version_id
    if model is DatasetImportBatch:
        return DatasetImportBatch.id == rows.batch_id
    if model is DatasetItem:
        return DatasetItem.id == rows.item_id
    return DatasetItemPrivate.dataset_item_id == rows.item_id


def _change(model: type[Base], name: str, value: Any) -> Case:
    return lambda sealed, _: update(model).where(_own(model, sealed)).values({name: value})


def _remove(model: type[Base]) -> Case:
    return lambda sealed, _: delete(model).where(_own(model, sealed))


WRITES: dict[str, Case] = {
    **{
        f"change {model.__tablename__}.{name}": _change(model, name, value)
        for model, values in CHANGES.items()
        for name, value in values.items()
    },
    **{f"delete {model.__tablename__}": _remove(model) for model in CHANGES},
    "add a batch": lambda sealed, _: insert(DatasetImportBatch).values(
        batch_row(sealed.version_id, sealed.user_id, source_ordinal=2)
    ),
    "add an item": lambda sealed, _: insert(DatasetItem).values(
        item_row(sealed.batch_id, source_row_no=3)
    ),
    "add a private row": lambda sealed, _: insert(DatasetItemPrivate).values(
        private_row(sealed.bare_item_id)
    ),
    "move a draft batch in": lambda sealed, draft: (
        update(DatasetImportBatch)
        .where(DatasetImportBatch.id == draft.batch_id)
        .values(dataset_version_id=sealed.version_id, source_ordinal=2)
    ),
    "move a draft item in": lambda sealed, draft: (
        update(DatasetItem)
        .where(DatasetItem.id == draft.item_id)
        .values(dataset_import_batch_id=sealed.batch_id, source_row_no=3)
    ),
    "move a draft private row in": lambda sealed, draft: (
        update(DatasetItemPrivate)
        .where(DatasetItemPrivate.dataset_item_id == draft.item_id)
        .values(dataset_item_id=sealed.bare_item_id)
    ),
    "move a sealed batch out": lambda sealed, draft: (
        update(DatasetImportBatch)
        .where(DatasetImportBatch.id == sealed.batch_id)
        .values(dataset_version_id=draft.version_id, source_ordinal=2)
    ),
    "move a sealed item out": lambda sealed, draft: (
        update(DatasetItem)
        .where(DatasetItem.id == sealed.item_id)
        .values(dataset_import_batch_id=draft.batch_id, source_row_no=3)
    ),
    "move a sealed private row out": lambda sealed, draft: (
        update(DatasetItemPrivate)
        .where(DatasetItemPrivate.dataset_item_id == sealed.item_id)
        .values(dataset_item_id=draft.bare_item_id)
    ),
    "move a draft version to the sealed dataset": lambda sealed, draft: (
        update(DatasetVersion)
        .where(DatasetVersion.id == draft.version_id)
        .values(dataset_id=sealed.dataset_id, version_no=2)
    ),
    "add a version that is already sealed": lambda sealed, _: insert(DatasetVersion).values(
        version_row(
            sealed.dataset_id,
            version_no=2,
            state="sealed",
            content_digest=OTHER_TEXT,
            sealed_at=WHEN,
        )
    ),
}


def _replacement(model: type[Base], sealed: DatasetRows, draft: DatasetRows) -> dict[str, Any]:
    """Return a row under the draft that reuses the identifier of the sealed row."""
    if model is DatasetVersion:
        return version_row(draft.dataset_id, id=sealed.version_id, version_no=2)
    if model is DatasetImportBatch:
        return batch_row(draft.version_id, draft.user_id, id=sealed.batch_id, source_ordinal=2)
    if model is DatasetItem:
        return item_row(draft.batch_id, id=sealed.item_id, source_row_no=3)
    return private_row(sealed.item_id, hidden_answer=None)


def _upsert(model: type[Base]) -> Case:
    build = sqlite_insert if ON_SQLITE else postgres_insert
    key = [column.name for column in model.__table__.primary_key]
    changed = next(iter(CHANGES[model].keys() - set(key)))
    return lambda sealed, draft: (
        build(model)
        .values(_replacement(model, sealed, draft))
        .on_conflict_do_update(index_elements=key, set_={changed: CHANGES[model][changed]})
    )


WRITES |= {f"upsert {model.__tablename__}": _upsert(model) for model in CHANGES}


def _replace(model: type[Base]) -> Case:
    return lambda sealed, draft: (
        insert(model).prefix_with("OR REPLACE").values(_replacement(model, sealed, draft))
    )


def _replace_by_rowid(model: type[Base]) -> Case:
    """Replace through the hidden unique ``rowid``, with every other key free."""
    stored = model.__table__
    with_rowid = table(
        model.__tablename__,
        column("rowid", Integer),
        *(column(c.name, c.type) for c in stored.columns),
    )

    def build(sealed: DatasetRows, draft: DatasetRows) -> Executable:
        free_id = uuid.uuid4() if model is not DatasetItemPrivate else draft.bare_item_id
        key = next(iter(stored.primary_key)).name
        row = _replacement(model, sealed, draft) | {key: free_id}
        rowid = select(literal_column("rowid")).select_from(stored).where(_own(model, sealed))
        statement = insert(with_rowid).prefix_with("OR REPLACE")
        return statement.values({"rowid": rowid.scalar_subquery()} | row)

    return build


SQLITE_WRITES: dict[str, Case] = {
    **{
        f"replace {model.__tablename__} by its rowid": _replace_by_rowid(model) for model in CHANGES
    },
    **{f"replace {model.__tablename__}": _replace(model) for model in CHANGES},
    "replace a version by its number": lambda sealed, _: (
        insert(DatasetVersion)
        .prefix_with("OR REPLACE")
        .values(version_row(sealed.dataset_id, version_no=1))
    ),
    "replace a batch by its order": lambda sealed, _: (
        insert(DatasetImportBatch)
        .prefix_with("OR REPLACE")
        .values(batch_row(sealed.version_id, sealed.user_id))
    ),
    "replace an item by its row number": lambda sealed, _: (
        insert(DatasetItem).prefix_with("OR REPLACE").values(item_row(sealed.batch_id))
    ),
}
POSTGRES_WRITES: dict[str, Case] = {
    f"truncate {names}": lambda _sealed, _draft, names=names: text(f"TRUNCATE {names}")
    for names in (
        "dataset_item_private",
        "dataset_item, dataset_item_private",
        "dataset_item CASCADE",
        "dataset_import_batch CASCADE",
        "dataset_version CASCADE",
        "dataset CASCADE",
    )
}
TIER_WRITES = WRITES | (SQLITE_WRITES if ON_SQLITE else POSTGRES_WRITES)


async def _sealed_and_draft(engine: AsyncEngine) -> tuple[DatasetRows, DatasetRows]:
    user_id = await write_user(engine, "sealed@example.test")
    sealed = await write_version(engine, user_id, sealed=True)
    return sealed, await write_version(engine, user_id)


@pytest.mark.parametrize("name", TIER_WRITES)
async def test_a_sealed_version_refuses_the_write(dataset_engine: AsyncEngine, name: str) -> None:
    """[05-03-S37] 已定版不得原地改, one statement per case; nothing is left changed."""
    sealed, draft = await _sealed_and_draft(dataset_engine)
    before = await read_rows(dataset_engine)
    match = "dataset tables cannot be truncated" if name.startswith("truncate") else REFUSED

    with pytest.raises(IntegrityError, match=match):
        async with dataset_engine.begin() as conn:
            await conn.execute(TIER_WRITES[name](sealed, draft))

    assert await read_rows(dataset_engine) == before


def test_every_column_of_the_protected_tables_is_tried() -> None:
    for model, values in CHANGES.items():
        assert values.keys() == {column.name for column in model.__table__.columns}


async def test_a_sealed_version_does_not_go_back_to_draft(dataset_engine: AsyncEngine) -> None:
    """[05-03-S39] 已定版不得回到草稿, also with the sealing fields cleared to satisfy the CHECK."""
    sealed, _ = await _sealed_and_draft(dataset_engine)
    before = await read_rows(dataset_engine)

    with pytest.raises(IntegrityError, match=REFUSED):
        async with dataset_engine.begin() as conn:
            await conn.execute(
                update(DatasetVersion)
                .where(DatasetVersion.id == sealed.version_id)
                .values(state="draft", content_digest=None, sealed_at=None)
            )

    assert await read_rows(dataset_engine) == before


async def test_an_item_has_no_second_private_row(dataset_engine: AsyncEngine) -> None:
    """同一個項目的第二筆受保護紀錄被拒絕."""
    _, draft = await _sealed_and_draft(dataset_engine)

    with pytest.raises(IntegrityError, match=UNIQUE):
        async with dataset_engine.begin() as conn:
            await conn.execute(insert(DatasetItemPrivate), [private_row(draft.item_id)])


async def test_a_draft_can_be_filled_corrected_sealed_and_discarded(
    dataset_engine: AsyncEngine,
) -> None:
    """The triggers leave a draft alone, with a sealed parent in the same dataset too."""
    sealed, _ = await _sealed_and_draft(dataset_engine)
    draft = await write_version(
        dataset_engine,
        sealed.user_id,
        dataset_id=sealed.dataset_id,
        version_no=2,
        parent_version_id=sealed.version_id,
    )
    kept = {model: values for model, values in CHANGES.items() if model is not DatasetVersion}
    async with dataset_engine.begin() as conn:
        for model, values in kept.items():
            for name, value in values.items():
                if value != OTHER_ID:
                    await conn.execute(
                        update(model).where(_own(model, draft)).values({name: value})
                    )
        await conn.execute(insert(DatasetItemPrivate), [private_row(draft.bare_item_id)])
        for private_model in (DatasetItemPrivate, DatasetItem):
            await conn.execute(delete(private_model).where(_own(private_model, draft)))

    async with dataset_engine.connect() as conn:
        await seal(conn, draft.version_id)
        await conn.rollback()
    async with dataset_engine.begin() as conn:
        bare = DatasetItemPrivate.dataset_item_id == draft.bare_item_id
        await conn.execute(delete(DatasetItemPrivate).where(bare))
        await conn.execute(delete(DatasetItem).where(DatasetItem.id == draft.bare_item_id))
        for left in (DatasetImportBatch, DatasetVersion):
            await conn.execute(delete(left).where(_own(left, draft)))

    async with dataset_engine.connect() as conn:
        versions = await conn.execute(
            select(DatasetVersion.id).where(DatasetVersion.dataset_id == sealed.dataset_id)
        )
        assert versions.scalars().all() == [sealed.version_id]


async def test_an_update_does_not_replace_a_sealed_version(dataset_engine: AsyncEngine) -> None:
    """``UPDATE OR REPLACE`` deletes the row whose number it takes, without a delete trigger.

    PostgreSQL has no such statement; there the plain update is refused by the unique key.
    """
    user_id = await write_user(dataset_engine, "update-replace@example.test")
    async with dataset_engine.begin() as conn:
        dataset_id = uuid.uuid4()
        empty = version_row(dataset_id)
        await conn.execute(
            insert(Dataset), [{"id": dataset_id, "created_by_user_id": user_id, "created_at": WHEN}]
        )
        await conn.execute(insert(DatasetVersion), [empty])
        await seal(conn, empty["id"])
        draft = version_row(dataset_id, version_no=2)
        await conn.execute(insert(DatasetVersion), [draft])
    before = await read_rows(dataset_engine)

    renumber = update(DatasetVersion).where(DatasetVersion.id == draft["id"]).values(version_no=1)
    if ON_SQLITE:
        renumber = renumber.prefix_with("OR REPLACE")
    with pytest.raises(IntegrityError, match=REFUSED if ON_SQLITE else UNIQUE):
        async with dataset_engine.begin() as conn:
            await conn.execute(renumber)

    assert await read_rows(dataset_engine) == before
