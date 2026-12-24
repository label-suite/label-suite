"""Importing source files into a draft: what is stored, what is refused, what never leaks.

Spec ``dataset-ingestion``. The files go through the real reading, storing and writing
services on both databases; ``tests/factories/datasets.py`` only builds their made-up content.
"""

import dataclasses
import json
import uuid
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.upload_storage import UploadStorage
from app.modules.dataset.classification import ColumnNeeds, FileReview
from app.modules.dataset.import_plan import FilePlan, ImportPlan, KeptFiles
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.service.importing import ImportContext
from app.modules.dataset.stored_files import review_scope, source_scope
from tests.factories.datasets import (
    CANARIES,
    WHEN,
    canary_file,
    import_draft,
    source_file,
    stored_items,
)
from tests.integration.dataset_rows import DATASET_MODELS, private_row, write_user

pytestmark = pytest.mark.integration


@pytest.fixture
async def db(dataset_engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    async with async_sessionmaker(dataset_engine, expire_on_commit=False)() as session:
        yield session


@pytest.fixture
async def user_id(dataset_engine: AsyncEngine) -> uuid.UUID:
    return await write_user(dataset_engine, "creator@example.com")


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return tmp_path / "uploads"


async def _batches(db: AsyncSession, version_id: uuid.UUID) -> list[DatasetImportBatch]:
    rows = await db.scalars(
        select(DatasetImportBatch)
        .where(DatasetImportBatch.dataset_version_id == version_id)
        .order_by(DatasetImportBatch.source_ordinal)
    )
    return list(rows)


# --- what is stored --------------------------------------------------------------------


async def test_every_item_can_be_traced_to_its_source(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S01] Scenario: 每一筆資料追溯得到來源."""
    first = json.dumps({"data": {"a/b": [{"t": "one", "g": 1}, {"t": "two", "g": 2}]}})
    second = json.dumps({"data": {"a/b": [{"t": "three", "g": 3}]}})
    files = [
        source_file(first.encode(), public=["t"], answer=["g"], name="first.json"),
        source_file(second.encode(), public=["t", "g"], name="second.json"),
    ]

    imported = await import_draft(db, root, user_id, files, record_source=["data", "a/b"])

    batches = await _batches(db, imported.version_id)
    assert [
        (b.source_ordinal, b.source_name, b.record_path, b.preprocessing_version, b.item_count)
        for b in batches
    ] == [
        (1, "first.json", "/data/a~1b", "dataset-reader/2", 2),
        (2, "second.json", "/data/a~1b", "dataset-reader/2", 1),
    ]
    assert [b.classification_manifest["answer"] for b in batches] == [["g"], []]
    assert len({b.source_digest for b in batches}) == 2
    assert [b.source_byte_size for b in batches] == [len(first), len(second)]
    items = await stored_items(db, imported.version_id)
    assert [(i.ordinal, i.row_no, i.public, i.answer) for i in items] == [
        (1, 1, {"t": "one"}, {"g": 1}),
        (1, 2, {"t": "two"}, {"g": 2}),
        (2, 1, {"t": "three", "g": 3}, None),
    ]
    storage = UploadStorage(root)
    for batch, content in zip(batches, (first, second), strict=True):
        with storage.open(source_scope(imported.dataset_id), batch.source_ref) as stored:
            assert stored.read() == content.encode()


async def test_the_draft_belongs_to_its_creator_and_one_moment(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    imported = await import_draft(db, root, user_id, [canary_file()])

    dataset = await db.get_one(Dataset, imported.dataset_id)
    version = await db.get_one(DatasetVersion, imported.version_id)
    assert (dataset.created_by_user_id, dataset.created_at) == (user_id, WHEN)
    assert (version.version_no, version.state, version.parent_version_id) == (1, "draft", None)
    assert (version.content_digest, version.sealed_at, version.created_at) == (None, None, WHEN)


async def test_the_same_content_in_two_batches_is_not_a_repeat(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S04] Scenario: 跨批次的相同內容不算重複."""
    file = source_file([{"id": row} for row in (1, 2, 3)], public=["id"])

    imported = await import_draft(db, root, user_id, [file, file])

    items = await stored_items(db, imported.version_id)
    assert len({item.item_id for item in items}) == 6
    assert [(item.ordinal, item.public["id"]) for item in items] == [
        (ordinal, row) for ordinal in (1, 2) for row in (1, 2, 3)
    ]
    digests = [batch.source_digest for batch in await _batches(db, imported.version_id)]
    assert digests[0] != digests[1]


async def test_skipped_items_keep_their_row_numbers(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S66] Scenario: 略過的紀錄不影響行序."""
    file = source_file([{"a": 1}, "a text", {"a": 2}], public=["a"])

    imported = await import_draft(db, root, user_id, [file])

    assert [item.row_no for item in await stored_items(db, imported.version_id)] == [1, 3]


async def test_each_item_has_exactly_one_private_row(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S14] Scenario: 受保護紀錄恰好一筆."""
    imported = await import_draft(
        db, root, user_id, [source_file([{"a": row} for row in range(3)], public=["a"])]
    )
    items = await stored_items(db, imported.version_id)

    assert len(items) == 3
    assert await db.scalar(select(func.count()).select_from(DatasetItemPrivate)) == 3
    with pytest.raises(IntegrityError):
        await db.execute(insert(DatasetItemPrivate).values(private_row(items[0].item_id)))
    await db.rollback()


async def test_an_answer_may_be_missing(db: AsyncSession, user_id: uuid.UUID, root: Path) -> None:
    """[05-03-S15] Scenario: 沒有答案時那一格可以是空的."""
    rows = [{"t": "a", "g": "x"}, {"t": "b", "g": ""}]
    files = [
        source_file(rows, public=["t"], answer=["g"]),
        source_file(rows, public=["t", "g"]),
    ]

    imported = await import_draft(db, root, user_id, files)

    items = await stored_items(db, imported.version_id)
    assert [item.answer for item in items] == [{"g": "x"}, None, None, None]
    assert [item.public for item in items[2:]] == rows


async def test_a_file_without_records_is_still_a_batch(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S19] Scenario: 零筆可接受的檔案仍成一批."""
    files = [
        source_file([{"a": 1}], public=["a"]),
        source_file(b"[]"),
        source_file([{"a": 2}], public=["a"]),
    ]

    imported = await import_draft(db, root, user_id, files)

    batches = await _batches(db, imported.version_id)
    assert [(b.source_ordinal, b.item_count) for b in batches] == [(1, 1), (2, 0), (3, 1)]


async def test_english_splits_mean_the_same(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S50] Scenario: 英文的切分寫法視為同義."""
    spellings = ["train", "validation", "test", "訓練", "驗證", "測試"]
    file = source_file([{"s": spelling} for spelling in spellings], split=["s"])

    imported = await import_draft(db, root, user_id, [file])

    items = await stored_items(db, imported.version_id)
    assert [item.split for item in items] == ["train", "validation", "test"] * 2


async def test_a_blank_split_is_imported_as_none(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S59] Scenario: 切分是空白的紀錄照常匯入."""
    file = source_file(
        [{"a": 1, "s": "test"}, {"a": 2, "s": ""}, {"a": 3}], public=["a"], split=["s"]
    )

    imported = await import_draft(db, root, user_id, [file])

    assert [item.split for item in await stored_items(db, imported.version_id)] == [
        "test",
        None,
        None,
    ]


async def test_the_review_and_its_document_are_stored_with_the_batch(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    review = FileReview("deidentified_before_upload", " as typed ")
    files = [dataclasses.replace(canary_file(), review=review, evidence=None), canary_file()]

    imported = await import_draft(db, root, user_id, files)

    first, second = await _batches(db, imported.version_id)
    assert (first.review_outcome, first.review_basis, first.review_evidence) == (
        "deidentified_before_upload",
        " as typed ",
        None,
    )
    assert (second.reviewed_by_user_id, second.reviewed_at) == (user_id, WHEN)
    assert second.review_evidence is not None
    assert second.review_evidence["filename"] == CANARIES["evidence_name"]
    with UploadStorage(root).open(
        review_scope(imported.dataset_id), second.review_evidence["object_key"]
    ) as document:
        assert document.read() == CANARIES["evidence"].encode()


async def test_reasons_padded_past_the_column_keep_their_five_hundred_characters(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    file = source_file([{"a": 1}, {"a": 2}], public=["a"], basis="\n" + "據" * 500 + "  ")

    imported = await import_draft(db, root, user_id, [file])

    [batch] = await _batches(db, imported.version_id)
    assert batch.review_basis == "據" * 500


async def test_missing_answers_of_the_test_set_are_counted_at_import(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    rows = [{"s": "test", "g": "" if row % 2 else "x"} for row in range(1, 141)]

    imported = await import_draft(db, root, user_id, [source_file(rows, answer=["g"], split=["s"])])

    [batch] = await _batches(db, imported.version_id)
    assert batch.missing_answer_count == 70
    assert batch.missing_answer_rows == list(range(1, 100, 2))


async def test_content_outside_the_record_source_is_stored_nowhere(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 來源以外的答案沒有被存下來 (the database half)."""
    content = json.dumps({"data": [{"a": 1}, {"a": 2}], "answers": ["CANARY-OUTSIDE-1"]})

    await import_draft(
        db, root, user_id, [source_file(content.encode(), public=["a"])], record_source=["data"]
    )

    for model in DATASET_MODELS:
        rows = (await db.execute(select(model.__table__))).all()
        assert rows
        assert "CANARY-OUTSIDE-1" not in str(rows)


# --- how it is written -----------------------------------------------------------------


async def _statements(
    engine: AsyncEngine, root: Path, user_id: uuid.UUID, rows: int, batch_rows: int
) -> list[str]:
    """Import ``rows`` records and return every ``INSERT`` that was sent."""
    seen: list[str] = []

    def record(*args: Any) -> None:
        if str(args[2]).lstrip().upper().startswith("INSERT"):
            seen.append(str(args[2]))

    file = source_file([{"a": row, "g": row} for row in range(rows)], public=["a"], answer=["g"])
    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        async with async_sessionmaker(engine)() as db:
            await import_draft(db, root, user_id, [file], batch_rows=batch_rows)
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)
    return seen


async def test_statements_follow_the_batches_and_not_the_records(
    dataset_engine: AsyncEngine, user_id: uuid.UUID, root: Path
) -> None:
    """Design D9: two statements per batch of rows, whatever the batch holds."""
    few = await _statements(dataset_engine, root, user_id, 10, 100)
    full = await _statements(dataset_engine, root, user_id, 100, 100)
    three = await _statements(dataset_engine, root, user_id, 250, 100)

    assert len(few) == len(full) == 3 + 2
    assert len(three) == 3 + 2 * 3


async def test_two_tasks_of_different_kinds_import_the_same_dataset(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 新的輸出類型不改匯入 (Hard Rule 5).

    Nothing the import takes can carry a task type or an output type, so a type added to the
    platform cannot change it.
    """
    fields = {
        field.name
        for t in (ImportPlan, FilePlan, ColumnNeeds, ImportContext, KeptFiles)
        for field in dataclasses.fields(t)
    }
    assert fields == {
        "record_source", "files", "needs", "classification", "review", "evidence_index",
        "existing", "nested", "public", "filled", "account_id", "actor", "task_id", "now",
        "kept", "dataset_id", "version_id", "ordinals", "source_count", "record_count",
        "byte_size", "columns", "nested_found",
    }  # fmt: skip

    first = await import_draft(db, root, user_id, [canary_file()])
    second = await import_draft(db, root, user_id, [canary_file()])

    def content(items: list[Any]) -> list[Any]:
        return [dataclasses.replace(item, item_id=uuid.UUID(int=0)) for item in items]

    assert content(await stored_items(db, first.version_id)) == content(
        await stored_items(db, second.version_id)
    )


async def test_the_public_part_tells_nothing_about_the_protected_one(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    imported = await import_draft(db, root, user_id, [canary_file()])

    rows = (await db.execute(select(DatasetItem.__table__))).all()

    assert [item.public for item in await stored_items(db, imported.version_id)] == [
        {"text": f"public text {row}"} for row in (1, 2, 3)
    ]
    assert "CANARY" not in str(rows)
    assert "test" not in [value for row in rows for value in row]
