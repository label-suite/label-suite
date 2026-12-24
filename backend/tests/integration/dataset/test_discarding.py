"""Discarding a draft, and everything that must never be deleted.

Spec ``dataset-version`` "未定版的草稿可以整批丟棄", "已定版或被引用的一律不刪" and
"刪掉的資料讀不到".
"""

import uuid
from pathlib import Path

import pytest
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.upload_storage import UploadNotFoundError, UploadStorage
from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.models.private_items import DatasetItemPrivate
from app.modules.dataset.repository.drafts import DatasetDraftRepository
from app.modules.dataset.stored_files import source_scope
from app.modules.task.models import TaskRunItem
from tests.factories.datasets import (
    Imported,
    import_context,
    import_draft,
    import_service,
    stored_items,
    upload,
)
from tests.factories.tasks import add_task
from tests.integration.dataset_rows import bind, read_rows, write_cycle
from tests.support.annotation_work import add_run
from tests.support.dataset_drafts import (
    draft_file,
    draft_service,
    open_successor,
    refused_draft,
    seal_draft,
)
from tests.support.task_create import stored_files
from tests.support.version_removal import NOTHING_TO_REMOVE, removals

pytestmark = pytest.mark.integration


async def test_discarding_a_draft_leaves_the_other_version_and_its_files(
    db: AsyncSession, base: Imported, root: Path
) -> None:
    """[05-03-S43][05-03-S46] Scenarios: 未定版草稿可以整批刪除; 已刪除的資料不得被回傳."""
    before = await stored_items(db, base.version_id)
    files_before = set(stored_files(root))
    version_id = await open_successor(db, root, base, [1], [draft_file("c")])
    gone = await stored_items(db, version_id)
    added = (
        await db.scalars(
            select(DatasetImportBatch.source_ref).where(
                DatasetImportBatch.dataset_version_id == version_id,
                DatasetImportBatch.source_ordinal == 2,
            )
        )
    ).one()
    assert len(stored_files(root)) == len(files_before) + 2

    discarded = await draft_service(root).discard(db, version_id)
    await db.commit()
    storage = UploadStorage(root)
    discarded.delete(storage)
    discarded.delete(storage)

    assert "CANARY" not in repr(discarded) and added not in repr(discarded)
    assert await db.get(DatasetVersion, version_id, populate_existing=True) is None
    assert await stored_items(db, version_id) == []
    gone_ids = [item.item_id for item in gone]
    for column in (DatasetItem.id, DatasetItemPrivate.dataset_item_id):
        assert await db.scalar(select(func.count()).where(column.in_(gone_ids))) == 0
    with pytest.raises(UploadNotFoundError):
        storage.open(source_scope(base.dataset_id), added)
    assert set(stored_files(root)) == files_before
    assert await stored_items(db, base.version_id) == before


async def test_discarding_the_only_version_takes_the_dataset_along(
    db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    draft = await import_draft(db, root, user_id, [draft_file("a"), draft_file("b")])

    discarded = await draft_service(root).discard(db, draft.version_id)
    await db.commit()
    discarded.delete(UploadStorage(root))

    assert await db.get(Dataset, draft.dataset_id) is None
    assert stored_files(root) == []


async def test_a_failure_while_discarding_keeps_the_draft(
    audited_engine: AsyncEngine,
    db: AsyncSession,
    user_id: uuid.UUID,
    root: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Scenario: 丟棄途中失敗."""
    draft = await import_draft(db, root, user_id, [draft_file("a")])
    before, files = await read_rows(audited_engine), set(stored_files(root))

    async def broken(*_args: object) -> None:
        raise OperationalError("DELETE", {}, Exception("made up"))

    # nosemgrep: label-suite-test-self-mock-object -- T4 fault injection, design D3
    monkeypatch.setattr(DatasetDraftRepository, "delete_public", broken)
    with pytest.raises(OperationalError):
        await draft_service(root).discard(db, draft.version_id)
    await db.rollback()

    assert await read_rows(audited_engine) == before
    assert set(stored_files(root)) == files


async def _bound(db: AsyncSession, base: Imported) -> uuid.UUID:
    """Bind a task to the first version, and return the task."""
    task = await add_task(db, created_by=base.context.account_id)
    await bind(db, task.id, base.version_id)
    return task.id


async def _used(engine: AsyncEngine, db: AsyncSession, root: Path, base: Imported) -> uuid.UUID:
    """Let a round use the first version, close it, bind a second one and return that."""
    task_id = await _bound(db, base)
    await write_cycle(engine, task_id, base.version_id, closed=True)
    second = await open_successor(db, root, base, [2])
    await seal_draft(db, second, base)
    await bind(db, task_id, second)
    return second


@pytest.mark.parametrize("use", ["a task is bound to it", "a round used it"])
async def test_a_sealed_version_and_its_files_cannot_be_deleted(
    audited_engine: AsyncEngine, db: AsyncSession, base: Imported, root: Path, use: str
) -> None:
    """[05-03-S42] Scenario: 被引用時不得刪除."""
    if use == "a round used it":
        await _used(audited_engine, db, root, base)
    else:
        await _bound(db, base)
    before, files = await read_rows(audited_engine), set(stored_files(root))

    assert (
        await refused_draft(draft_service(root).discard(db, base.version_id), db) == "not_a_draft"
    )
    for model in (DatasetItemPrivate, DatasetItem, DatasetImportBatch, DatasetVersion):
        with pytest.raises(IntegrityError):
            await db.execute(delete(model))
        await db.rollback()
    with removals(root.parent) as worker:
        assert (await worker.remove(base.version_id)).result == "kept"
        assert await worker.sweep() == NOTHING_TO_REMOVE

    assert await read_rows(audited_engine) == before
    assert set(stored_files(root)) == files


async def test_a_version_that_was_used_or_is_in_use_stays(
    audited_engine: AsyncEngine, db: AsyncSession, base: Imported, root: Path
) -> None:
    """[05-03-S45] Scenario: 版本下架在定案前不得刪除.

    That the record of a version without content stays is in ``test_content_deleted_protection``.
    """
    second = await _used(audited_engine, db, root, base)
    before = await read_rows(audited_engine)

    for version_id in (base.version_id, second):
        discarding = draft_service(root).discard(db, version_id)
        assert await refused_draft(discarding, db) == "not_a_draft"
        with pytest.raises(IntegrityError):
            await db.execute(delete(DatasetVersion).where(DatasetVersion.id == version_id))
        await db.rollback()
        with removals(root.parent) as worker:
            assert (await worker.remove(version_id)).result == "kept"
            assert await worker.sweep() == NOTHING_TO_REMOVE

    assert await read_rows(audited_engine) == before


async def test_a_change_of_a_sealed_version_is_refused(
    db: AsyncSession, base: Imported, user_id: uuid.UUID, root: Path
) -> None:
    changing = draft_service(root).protect_column(db, base.version_id, 1, "note")
    assert await refused_draft(changing, db) == "not_a_draft"

    imports, sent = import_service(root), upload([draft_file("c")])
    with await imports.prepare(sent.files, sent.plan) as prepared:
        stored = await imports.store(prepared, sent.evidence, base.dataset_id)
        adding = draft_service(root).add_files(
            db, base.version_id, prepared, stored, import_context(user_id)
        )
        assert await refused_draft(adding, db) == "not_a_draft"


async def test_a_draft_whose_item_is_in_a_run_stays(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """[05-03-S44] Scenario: 被回合引用的項目不得刪除."""
    draft = await import_draft(db, root, user_id, [draft_file("a")])
    item_id = (await stored_items(db, draft.version_id))[0].item_id
    run = await add_run(db, (await add_task(db, created_by=user_id)).id)
    db.add(
        TaskRunItem(
            task_run_id=run.run_id,
            dataset_item_id=item_id,
            task_run_cycle_id=run.cycle_id,
            list_position=1,
        )
    )
    await db.commit()
    before, files = await read_rows(audited_engine), set(stored_files(root))

    assert await refused_draft(draft_service(root).discard(db, draft.version_id), db) == "in_use"

    assert await read_rows(audited_engine) == before
    assert set(stored_files(root)) == files
