"""Successor versions and drafts: what they copy, what may change, and what may go.

Spec ``dataset-version`` from "後繼版本是自己的完整快照" on. No page opens a draft yet, so the
service is called directly; every dataset comes from a real import.
"""

import uuid
from pathlib import Path

import pytest
from pydantic import SecretStr
from sqlalchemy import func, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.dataset.manifest import read_manifest
from app.modules.dataset.models import DatasetImportBatch, DatasetVersion
from app.modules.dataset.service.drafts import DatasetDraftService
from app.modules.dataset.service.scoring_access import SCORING_READ_GRANTS
from app.modules.dataset.service.sealing import DatasetSealingService
from tests.factories.datasets import (
    Imported,
    import_dataset,
    import_draft,
    source_file,
    stored_items,
)
from tests.factories.tasks import add_task
from tests.integration.dataset_rows import DIGEST, WHEN, bind, read_rows, version_row, write_cycle
from tests.support.dataset_drafts import (
    draft_file,
    draft_service,
    open_successor,
    refused_draft,
    seal_draft,
    without_ids,
)
from tests.support.datasets import statements
from tests.support.task_create import stored_files
from tests.support.version_removal import NOTHING_TO_REMOVE, removals

pytestmark = pytest.mark.integration


# --- successor versions ----------------------------------------------------------------


async def test_a_successor_has_its_own_complete_rows(
    audited_engine: AsyncEngine, db: AsyncSession, base: Imported, root: Path
) -> None:
    """[05-03-S38][05-03-S07][05-03-S40] Scenarios: 改內容要建後繼版本; 父版本只記錄版本來源;
    既有版本不因後繼版本改變, not by a deletion either, because a round used it."""
    task = await add_task(db, created_by=base.context.account_id)
    await bind(db, task.id, base.version_id)
    await write_cycle(audited_engine, task.id, base.version_id, closed=True)
    before = await stored_items(db, base.version_id)
    rows_before = await read_rows(audited_engine)

    version_id = await open_successor(db, root, base, [1], [draft_file("c", rows=3)])
    sealed = await seal_draft(db, version_id, base)
    await db.commit()

    version = await db.get_one(DatasetVersion, version_id)
    assert (sealed.version_no, version.parent_version_id, sealed.item_count) == (
        2,
        base.version_id,
        5,
    )
    items = await stored_items(db, version_id)
    assert without_ids(items[:2]) == without_ids(before[:2])
    assert [item.public["text"] for item in items] == ["a1", "a2", "c1", "c2", "c3"]
    assert not {item.item_id for item in items} & {item.item_id for item in before}
    assert {item.item_id.version for item in items} == {4}
    await bind(db, task.id, version_id)
    with removals(root.parent) as worker:
        assert (await worker.remove(base.version_id)).result == "kept"
        assert await worker.sweep() == NOTHING_TO_REMOVE
    assert await stored_items(db, base.version_id) == before
    rows_after = await read_rows(audited_engine)
    assert all(rows_before[table] <= rows_after[table] for table in rows_before)


async def test_a_kept_batch_keeps_its_digest_and_a_new_copy_of_the_file_does_not_match(
    db: AsyncSession, base: Imported, root: Path
) -> None:
    """Scenario: 同一個版本裡也試不出答案."""
    version_id = await open_successor(db, root, base, [1], [draft_file("a")])

    digests = (
        await db.execute(
            select(DatasetImportBatch.dataset_version_id, DatasetImportBatch.source_digest)
            .where(DatasetImportBatch.source_name == "a.json")
            .order_by(DatasetImportBatch.source_ordinal)
        )
    ).all()
    first = next(row.source_digest for row in digests if row.dataset_version_id == base.version_id)
    copies = [row.source_digest for row in digests if row.dataset_version_id == version_id]
    assert len(copies) == 2
    assert copies[0] == first
    assert copies[1] != first


async def test_kept_batches_take_the_order_they_are_given(
    db: AsyncSession, base: Imported, root: Path
) -> None:
    for path in stored_files(root):
        path.unlink()  # a kept file is never read again

    version_id = await open_successor(db, root, base, [2, 1])

    items = await stored_items(db, version_id)
    assert [(item.ordinal, item.public["text"]) for item in items] == [
        (1, "b1"),
        (1, "b2"),
        (2, "a1"),
        (2, "a2"),
    ]
    await seal_draft(db, version_id, base)


async def test_a_kept_batch_still_seals_after_the_key_was_replaced(
    db: AsyncSession, base: Imported, root: Path
) -> None:
    """A lost key costs the comparison of old digests, never the data (system-design)."""
    version_id = await open_successor(db, root, base, [1, 2])

    sealed = await DatasetSealingService(SecretStr("another key" * 4)).seal(
        db, version_id, base.context.for_sealing()
    )

    assert sealed.item_count == 4


async def test_copying_reads_no_protected_value(
    audited_engine: AsyncEngine, db: AsyncSession, base: Imported, root: Path
) -> None:
    with statements(audited_engine) as seen:
        await draft_service(root).open_successor(
            db, base.version_id, [1, 2], None, None, base.context
        )

    touching = [statement for statement in seen if "hidden_answer" in statement]
    assert len(touching) == 2
    assert all(statement.startswith("INSERT INTO") for statement in touching)


@pytest.mark.parametrize("kept", [[3], [0], [1, 1]])
async def test_only_existing_batches_can_be_kept(
    db: AsyncSession, base: Imported, root: Path, kept: list[int]
) -> None:
    opening = draft_service(root).open_successor(
        db, base.version_id, kept, None, None, base.context
    )

    assert await refused_draft(opening, db) == "unknown_source"


async def test_a_successor_needs_a_sealed_parent(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    draft = await import_draft(db, root, user_id, [draft_file("a")])

    for version_id in (draft.version_id, uuid.uuid4()):
        opening = draft_service(root).open_successor(db, version_id, [1], None, None, draft.context)
        assert await refused_draft(opening, db) == "not_sealed"


async def test_a_parent_of_another_dataset_is_refused(
    db: AsyncSession, base: Imported, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S05] Scenario: 父版本不得跨資料集."""
    other, _ = await import_dataset(db, root, user_id, [draft_file("x")])

    with pytest.raises(IntegrityError):
        await db.execute(
            insert(DatasetVersion).values(
                version_row(
                    base.dataset_id, user_id, version_no=2, parent_version_id=other.version_id
                )
            )
        )
    await db.rollback()

    assert (
        await db.scalar(
            select(func.count())
            .select_from(DatasetVersion)
            .where(DatasetVersion.dataset_id == base.dataset_id)
        )
        == 1
    )


async def test_the_lineage_cannot_become_a_circle(
    db: AsyncSession, base: Imported, root: Path
) -> None:
    """[05-03-S06] Scenario: 父版本不得形成循環."""
    own = version_row(base.dataset_id, base.context.account_id, version_no=2)
    with pytest.raises(IntegrityError):
        await db.execute(insert(DatasetVersion).values({**own, "parent_version_id": own["id"]}))
    await db.rollback()

    successor = await open_successor(db, root, base, [1])
    with pytest.raises(IntegrityError):
        await db.execute(
            update(DatasetVersion)
            .where(DatasetVersion.id == base.version_id)
            .values(parent_version_id=successor)
        )
    await db.rollback()


async def test_a_version_with_a_successor_can_never_be_changed(
    db: AsyncSession, base: Imported, root: Path
) -> None:
    """[05-03-S06] Scenario: 父版本不得形成循環, why no circle is left to look for.

    There is no search for a circle: one needs a version that has a successor and gets its
    parent changed afterwards. Only a draft can be changed, and a draft has no successor,
    because every version starts as a draft and a dataset has one draft at most.
    """
    draft = await open_successor(db, root, base, [1])
    successor = version_row(
        base.dataset_id, base.context.account_id, version_no=3, parent_version_id=draft
    )

    with pytest.raises(IntegrityError, match=r"(?i)unique"):
        await db.execute(insert(DatasetVersion).values(successor))
    await db.rollback()
    sealed = {"state": "sealed", "content_digest": DIGEST, "sealed_at": WHEN}
    with pytest.raises(IntegrityError, match="a sealed dataset version never changes"):
        await db.execute(insert(DatasetVersion).values({**successor, **sealed}))
    await db.rollback()


# --- a stricter classification ---------------------------------------------------------


async def test_a_public_column_becomes_protected(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S28] Scenario: 草稿改分類只允許一個方向."""
    draft = await import_draft(db, root, user_id, [draft_file("a", rows=5), draft_file("b")])
    before = await stored_items(db, draft.version_id)

    with statements(audited_engine) as seen:
        await draft_service(root, page_rows=2).protect_column(db, draft.version_id, 1, "note")
        await db.commit()

    for statement in seen:
        if statement.lstrip().startswith("SELECT"):
            assert "protected_payload" not in statement
        assert "hidden_answer" not in statement and "declared_split" not in statement
        assert "RETURNING" not in statement or "dataset_version.id" in statement
    after = await stored_items(db, draft.version_id)
    for old, new in zip(before, after, strict=True):
        if old.ordinal == 2:
            assert new == old
            continue
        assert new.public == {"text": old.public["text"]}
        assert new.other == {"note": old.public["note"], **old.other}
        assert (new.item_id, new.answer, new.split) == (old.item_id, old.answer, old.split)
    sealed = await seal_draft(db, draft.version_id, draft)
    assert sealed.already_sealed is False


async def test_two_columns_can_move_and_the_manifest_remembers_them(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    content = '[{"a\\u0000":"\\ud800","b":1.10,"c":1},{"c":"中"},{"b":null}]'.encode()
    file = source_file(content, public=["a\x00", "b", "c"])
    draft = await import_draft(db, root, user_id, [file])

    for column in ("a\x00", "b"):
        await draft_service(root).protect_column(db, draft.version_id, 1, column)
    await db.commit()

    items = await stored_items(db, draft.version_id)
    assert [(item.public, item.other) for item in items] == [
        ({"c": 1}, {"b": 1.1, "a\x00": "\ud800"}),
        ({"c": "中"}, None),
        ({}, {"b": None}),
    ]
    manifest = await db.scalar(select(DatasetImportBatch.classification_manifest))
    assert manifest is not None
    stored = read_manifest(manifest)
    assert stored is not None
    assert (stored.columns.public, stored.columns.other) == (("c",), ("a\x00", "b"))
    assert stored.moved_to_other == ("a\x00", "b")
    await seal_draft(db, draft.version_id, draft)


async def test_changed_content_after_a_move_changes_the_digest(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """The moved column has its own digest, so sealing covers it as before."""
    digests = []
    for value in ("one", "two"):
        file = source_file([{"a": 1, "note": value}, {"a": 2}], public=["a", "note"])
        draft = await import_draft(db, root, user_id, [file])
        await draft_service(root).protect_column(db, draft.version_id, 1, "note")
        stored = await db.scalar(
            select(DatasetImportBatch.content_digests).where(
                DatasetImportBatch.dataset_version_id == draft.version_id
            )
        )
        assert stored is not None
        digests.append(stored)
        await db.commit()

    assert digests[0]["public"] == digests[1]["public"]
    assert digests[0]["moved"]["note"] != digests[1]["moved"]["note"]


@pytest.mark.parametrize("column", ["gold", "name", "split"])
async def test_a_protected_column_never_becomes_public(
    audited_engine: AsyncEngine,
    db: AsyncSession,
    user_id: uuid.UUID,
    root: Path,
    column: str,
) -> None:
    """[05-03-S29] Scenario: 受保護改公開被拒絕.

    ``protect_column`` is the only change of a classification there is, and it refuses a
    column that is not public.
    """
    draft = await import_draft(db, root, user_id, [draft_file("a")])
    before = await read_rows(audited_engine)

    changing = draft_service(root).protect_column(db, draft.version_id, 1, column)

    assert await refused_draft(changing, db) == "reupload_required"
    assert await read_rows(audited_engine) == before
    public = {name for name in vars(DatasetDraftService) if not name.startswith("_")}
    assert public == {"open_successor", "add_files", "protect_column", "discard"}


async def test_an_unclassified_column_cannot_be_classified(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S30] Scenario: 未分類欄位新增分類被拒絕."""
    draft = await import_draft(db, root, user_id, [draft_file("a")])
    before = await read_rows(audited_engine)

    changing = draft_service(root).protect_column(db, draft.version_id, 1, "CANARY-unknown")

    assert await refused_draft(changing, db) == "reupload_required"
    assert await read_rows(audited_engine) == before


async def test_a_change_gives_nobody_a_right_to_the_answers(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S31] Scenario: 修正分類不新增可讀答案的角色.

    The endpoints are covered by the canary test over the whole contract.
    """
    draft = await import_draft(db, root, user_id, [draft_file("a")])

    await draft_service(root).protect_column(db, draft.version_id, 1, "note")
    await db.commit()

    assert dict(SCORING_READ_GRANTS) == {}
