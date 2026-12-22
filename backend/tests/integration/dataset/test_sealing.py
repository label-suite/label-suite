"""Sealing a draft: what it checks, what it writes, and what it never reads.

Spec ``dataset-version`` "定版前先驗完" to "重試與同時定版只成立一次" and "兩種部署方式的結果相同".
Every draft comes from a real import; a test then damages one stored row, which only a draft
allows, to show that the damage stops the sealing.
"""

import asyncio
import hashlib
import json
import uuid
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Update, delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.core.audit import AuditEvent, AuditRecorder
from app.modules.dataset.errors import DatasetNotSealableError
from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.service.sealing import DatasetSealingService, SealedVersion
from tests.factories.datasets import (
    CANARIES,
    DIGEST_KEY,
    WHEN,
    Imported,
    canary_file,
    import_dataset,
    import_draft,
    source_file,
    stored_items,
)
from tests.integration.dataset_rows import batch_row, item_row
from tests.support.datasets import statements
from tests.support.task_create import stored_files

pytestmark = pytest.mark.integration

PROTECTED_COLUMNS = ("hidden_answer", "protected_payload", "declared_split")


@pytest.fixture
async def draft(db: AsyncSession, user_id: uuid.UUID, root: Path) -> Imported:
    """A draft of two files, three records each, with every kind of protected data."""
    return await import_draft(db, root, user_id, [canary_file(), canary_file()])


async def _seal(db: AsyncSession, imported: Imported) -> SealedVersion:
    service = DatasetSealingService(DIGEST_KEY)
    sealed = await service.seal(db, imported.version_id, imported.context.for_sealing())
    await db.commit()
    return sealed


async def _version(db: AsyncSession, version_id: uuid.UUID) -> DatasetVersion:
    await db.rollback()
    return await db.get_one(DatasetVersion, version_id, populate_existing=True)


async def _refused(db: AsyncSession, imported: Imported) -> str:
    """Try to seal, expect a refusal, and check that the version is untouched."""
    with pytest.raises(DatasetNotSealableError) as caught:
        await _seal(db, imported)
    version = await _version(db, imported.version_id)
    assert (version.state, version.content_digest, version.sealed_at) == ("draft", None, None)
    assert await db.scalar(select(func.count()).select_from(AuditEvent)) == 0
    assert "CANARY" not in str(caught.value) + repr(caught.value)
    return caught.value.reason


def _first_batch(imported: Imported) -> Update:
    return update(DatasetImportBatch).where(
        DatasetImportBatch.dataset_version_id == imported.version_id,
        DatasetImportBatch.source_ordinal == 1,
    )


async def _manifest(db: AsyncSession, imported: Imported) -> dict[str, Any]:
    manifest = await db.scalar(
        select(DatasetImportBatch.classification_manifest).where(
            DatasetImportBatch.dataset_version_id == imported.version_id,
            DatasetImportBatch.source_ordinal == 1,
        )
    )
    assert manifest is not None
    return dict(manifest)


# --- what stops it ---------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["public", "answer", "other"])
async def test_a_classification_with_a_column_left_out(
    db: AsyncSession, draft: Imported, kind: str
) -> None:
    """[05-03-S08] Scenario: 分類不完整不得定版."""
    manifest = await _manifest(db, draft)
    await db.execute(_first_batch(draft).values(classification_manifest={**manifest, kind: []}))
    await db.commit()

    assert await _refused(db, draft) == "classification"


async def test_a_classification_that_overlaps(db: AsyncSession, draft: Imported) -> None:
    """[05-03-S09] Scenario: 分類重疊不得定版."""
    manifest = await _manifest(db, draft)
    overlap = {**manifest, "public": [*manifest["public"], CANARIES["answer_column"]]}
    await db.execute(_first_batch(draft).values(classification_manifest=overlap))
    await db.commit()

    assert await _refused(db, draft) == "classification"


async def test_a_review_without_reasons(db: AsyncSession, draft: Imported) -> None:
    """[05-03-S10] Scenario: 個資審查未完成不得定版."""
    await db.execute(_first_batch(draft).values(review_basis=" "))
    await db.commit()

    assert await _refused(db, draft) == "review"


@pytest.mark.parametrize("digests", [{}, {"public": "0" * 64}])
async def test_missing_content_digests(
    db: AsyncSession, draft: Imported, digests: dict[str, str]
) -> None:
    await db.execute(_first_batch(draft).values(content_digests=digests))
    await db.commit()

    assert await _refused(db, draft) == "digests"


@pytest.mark.parametrize(
    ("missing", "reason"),
    [("private row", "private_count"), ("item", "item_count"), ("batch", "source_order")],
)
async def test_a_snapshot_with_something_missing(
    db: AsyncSession, user_id: uuid.UUID, root: Path, missing: str, reason: str
) -> None:
    """Scenario: 快照不完整不得定版."""
    draft = await import_draft(db, root, user_id, [canary_file()] * 3)
    items = [item for item in await stored_items(db, draft.version_id) if item.ordinal == 2]
    gone = [item.item_id for item in (items if missing == "batch" else items[:1])]
    await db.execute(delete(DatasetItemPrivate).where(DatasetItemPrivate.dataset_item_id.in_(gone)))
    if missing != "private row":
        await db.execute(delete(DatasetItem).where(DatasetItem.id.in_(gone)))
    if missing == "batch":
        await db.execute(delete(DatasetImportBatch).where(DatasetImportBatch.source_ordinal == 2))
    await db.commit()

    assert await _refused(db, draft) == reason


async def test_a_version_without_a_batch(db: AsyncSession, draft: Imported) -> None:
    await db.execute(delete(DatasetItemPrivate))
    await db.execute(delete(DatasetItem))
    await db.execute(delete(DatasetImportBatch))
    await db.commit()

    assert await _refused(db, draft) == "source_order"


# --- what it writes --------------------------------------------------------------------


async def test_the_four_changes_happen_together(db: AsyncSession, draft: Imported) -> None:
    """[05-03-S32] Scenario: 定版四樣一起成立."""
    sealed = await _seal(db, draft)

    version = await _version(db, draft.version_id)
    assert (version.state, version.sealed_at) == ("sealed", WHEN)
    assert version.content_digest == sealed.content_digest
    assert (sealed.version_no, sealed.item_count, sealed.already_sealed) == (1, 6, False)
    [record] = (await db.scalars(select(AuditEvent))).all()
    assert (record.action, record.target_type, record.target_id, record.task_id) == (
        "dataset_version.sealed",
        "dataset_version",
        str(draft.version_id),
        draft.context.task_id,
    )
    assert record.payload_summary == {
        "changes": {},
        "details": {"version_no": 1, "batch_count": 2, "item_count": 6},
    }
    assert (record.pii_values, record.occurred_at) == (None, WHEN)
    assert record.actor_user_id == draft.context.account_id


async def test_an_import_for_a_task_is_sealed_in_the_same_transaction(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    imported, sealed = await import_dataset(db, root, user_id, [canary_file()])

    version = await _version(db, imported.version_id)
    assert (version.state, version.content_digest) == ("sealed", sealed.content_digest)
    assert sealed.item_count == 3


async def test_a_failure_undoes_all_of_it(
    db: AsyncSession, draft: Imported, monkeypatch: pytest.MonkeyPatch
) -> None:
    """[05-03-S33] Scenario: 定版失敗完全回滾."""

    def broken(*_args: object) -> None:
        raise OperationalError("INSERT", {}, Exception("made up"))

    with monkeypatch.context() as patched:
        # nosemgrep: label-suite-test-self-mock-object -- T4 fault injection, 05-03-S33
        patched.setattr(AuditRecorder, "record", broken)
        with pytest.raises(OperationalError):
            await _seal(db, draft)

    version = await _version(db, draft.version_id)
    assert (version.state, version.content_digest, version.sealed_at) == ("draft", None, None)
    assert await db.scalar(select(func.count()).select_from(AuditEvent)) == 0
    assert (await _seal(db, draft)).already_sealed is False


async def test_sealing_reads_no_answer_and_opens_no_file(
    audited_engine: AsyncEngine, db: AsyncSession, draft: Imported, root: Path
) -> None:
    """[05-03-S34] Scenario: 定版不讀含答案的原始資料."""
    for path in stored_files(root):
        path.unlink()

    with statements(audited_engine) as seen:
        await _seal(db, draft)

    assert any("dataset_item_private" in statement for statement in seen)
    for statement in seen:
        assert not [column for column in PROTECTED_COLUMNS if column in statement]
        assert "missing_answer" not in statement


# --- once only -------------------------------------------------------------------------


async def test_sealing_again_gives_the_same_result(db: AsyncSession, draft: Imported) -> None:
    """[05-03-S35] Scenario: 重試得到同樣的結果."""
    first = await _seal(db, draft)
    second = await _seal(db, draft)

    assert (second.content_digest, second.sealed_at, second.item_count) == (
        first.content_digest,
        first.sealed_at,
        first.item_count,
    )
    assert second.already_sealed is True
    assert await db.scalar(select(func.count()).select_from(DatasetVersion)) == 1
    assert await db.scalar(select(func.count()).select_from(AuditEvent)) == 1


async def test_two_sealings_at_once_make_one_result(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S36] Scenario: 並行定版不重複發布."""
    sessions = async_sessionmaker(audited_engine, expire_on_commit=False)

    async def seal(imported: Imported) -> SealedVersion:
        async with sessions() as session:
            return await _seal(session, imported)

    for round_no in range(1, 11):
        draft = await import_draft(db, root, user_id, [canary_file()])

        first, second = await asyncio.gather(seal(draft), seal(draft))

        assert (first.content_digest, first.sealed_at) == (second.content_digest, second.sealed_at)
        assert sorted([first.already_sealed, second.already_sealed]) == [False, True]
        await db.rollback()
        assert await db.scalar(select(func.count()).select_from(AuditEvent)) == round_no


async def test_the_same_content_has_another_digest_in_another_version(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 相同內容的兩個版本摘要不同."""
    first, sealed = await import_dataset(db, root, user_id, [canary_file()])
    second, sealed_again = await import_dataset(db, root, user_id, [canary_file()])

    digests = await db.execute(
        select(DatasetImportBatch.source_digest, DatasetImportBatch.source_digest_salt)
    )
    rows = digests.all()
    assert sealed.content_digest != sealed_again.content_digest
    assert len({row.source_digest for row in rows}) == len(rows) == 2
    assert len({row.source_digest_salt for row in rows}) == 2
    versions = (await db.scalars(select(DatasetVersion.digest_salt))).all()
    assert len(set(versions)) == 2
    assert first.version_id != second.version_id
    plain = hashlib.sha256(canary_file().content).hexdigest()
    assert plain not in str(rows)


# --- both databases --------------------------------------------------------------------


async def test_both_databases_protect_the_same_way(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S47] Scenario: 兩種部署方式的保護一致."""
    files = [
        source_file(
            [
                {"t": "a", "g": 1, "s": "test", "p": "x"},
                "skipped",
                {"t": "b", "g": "", "s": "訓練", "p": None},
            ],
            public=["t"],
            answer=["g"],
            split=["s"],
            other=["p"],
        ),
        source_file(b"[]"),
    ]

    imported, sealed = await import_dataset(db, root, user_id, files)

    items = await stored_items(db, imported.version_id)
    assert [(i.ordinal, i.row_no, i.public, i.split, i.answer, i.other) for i in items] == [
        (1, 1, {"t": "a"}, "test", {"g": 1}, {"p": "x"}),
        (1, 3, {"t": "b"}, "train", None, {"p": None}),
    ]
    assert len(sealed.content_digest) == 64
    batch_ids = (await db.scalars(select(DatasetImportBatch.id))).all()
    refused: list[Callable[[], Any]] = [
        lambda: insert(DatasetItem).values(item_row(batch_ids[0], source_row_no=1)),
        lambda: insert(DatasetImportBatch).values(
            batch_row(imported.version_id, user_id, source_ordinal=0)
        ),
        lambda: update(DatasetItem).values(public_payload={}),
    ]
    for statement in refused:
        with pytest.raises(IntegrityError):
            await db.execute(statement())
        await db.rollback()


async def test_special_characters_and_numbers_survive(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 特殊字元與數字原樣保留."""
    record = '{"a":"\\u0000中","b":"\\ud800","c":1.10,"d":1E5,"e":-0,"f":"😀\\u2028","g\\u0000":1}'
    names = list(json.loads(record))
    public = source_file(f"[{record},{record}]".encode(), public=names)
    hidden = source_file(f"[{record},{record}]".encode(), answer=names[:3], other=names[3:])

    first, _ = await import_dataset(db, root, user_id, [public])
    second, _ = await import_dataset(db, root, user_id, [hidden])

    assert [item.public for item in await stored_items(db, first.version_id)] == [
        json.loads(record)
    ] * 2
    for item in await stored_items(db, second.version_id):
        assert {**item.answer, **item.other} == json.loads(record)
