"""Two changes of one draft, or two new drafts, at the same time.

Spec ``dataset-version`` "同一個草稿的動作依序成立" and "一個資料集至多一個草稿". On PostgreSQL two
connections really overlap; SQLite has one writer, so the second change simply follows.
"""

import uuid
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.modules.dataset.errors import DatasetDraftError
from app.modules.dataset.models import Dataset, DatasetVersion
from app.modules.dataset.service.sealing import SealedVersion
from app.modules.dataset.stored_files import StoredFiles
from tests.factories.datasets import (
    Imported,
    import_draft,
    import_service,
    stored_items,
    upload,
)
from tests.support.dataset_drafts import draft_file, draft_service, refused_draft, seal_draft
from tests.support.datasets import overlapped

pytestmark = pytest.mark.integration


async def test_a_dataset_has_one_draft_at_most(
    audited_engine: AsyncEngine, db: AsyncSession, base: Imported, root: Path
) -> None:
    """[05-03-S18] Scenario: 第二個草稿被拒絕."""

    async def open_one(session: AsyncSession) -> uuid.UUID:
        return await draft_service(root).open_successor(
            session, base.version_id, [1], None, None, base.context
        )

    first, second = await overlapped(audited_engine, open_one, open_one)

    assert isinstance(first, uuid.UUID)
    assert isinstance(second, DatasetDraftError) and second.reason == "draft_exists"
    assert await refused_draft(open_one(db), db) == "draft_exists"
    drafts = select(func.count()).select_from(DatasetVersion).where(DatasetVersion.state == "draft")
    assert await db.scalar(drafts) == 1


async def test_protecting_a_column_and_sealing_take_turns(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 改分類和定版同時發生."""
    for _ in range(10):
        for protect_first in (True, False):
            draft = await import_draft(db, root, user_id, [draft_file("a")])

            async def protect(session: AsyncSession, draft: Imported = draft) -> None:
                await draft_service(root).protect_column(session, draft.version_id, 1, "note")

            async def seal(session: AsyncSession, draft: Imported = draft) -> SealedVersion:
                return await seal_draft(session, draft.version_id, draft)

            changes = (protect, seal) if protect_first else (seal, protect)
            _, second = await overlapped(audited_engine, *changes)

            await db.rollback()
            items = await stored_items(db, draft.version_id)
            version = await db.get_one(DatasetVersion, draft.version_id, populate_existing=True)
            assert version.state == "sealed"
            if protect_first:
                assert isinstance(second, SealedVersion)
                assert all("note" not in item.public and "note" in item.other for item in items)
            else:
                assert isinstance(second, DatasetDraftError) and second.reason == "not_a_draft"
                assert all("note" in item.public and "note" not in item.other for item in items)


async def test_adding_files_and_sealing_take_turns(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 加檔案和定版同時發生."""
    imports, sent = import_service(root), upload([draft_file("b")])
    with await imports.prepare(sent.files, sent.plan) as prepared:
        for _ in range(10):
            for add_first in (True, False):
                draft = await import_draft(db, root, user_id, [draft_file("a")])
                stored = await imports.store(prepared, sent.evidence, draft.dataset_id)

                async def add(
                    session: AsyncSession, draft: Imported = draft, stored: StoredFiles = stored
                ) -> None:
                    await draft_service(root).add_files(
                        session, draft.version_id, prepared, stored, draft.context
                    )

                async def seal(session: AsyncSession, draft: Imported = draft) -> SealedVersion:
                    return await seal_draft(session, draft.version_id, draft)

                changes = (add, seal) if add_first else (seal, add)
                first, second = await overlapped(audited_engine, *changes)

                sealed = second if add_first else first
                assert isinstance(sealed, SealedVersion)
                assert sealed.item_count == (4 if add_first else 2)
                await db.rollback()
                assert len(await stored_items(db, draft.version_id)) == sealed.item_count
                if not add_first:
                    assert isinstance(second, DatasetDraftError)
                    assert second.reason == "not_a_draft"


async def test_discarding_and_sealing_take_turns(
    audited_engine: AsyncEngine, db: AsyncSession, user_id: uuid.UUID, root: Path
) -> None:
    """Scenario: 丟棄和定版同時發生."""
    for _ in range(10):
        for discard_first in (True, False):
            draft = await import_draft(db, root, user_id, [draft_file("a")])

            async def discard(session: AsyncSession, draft: Imported = draft) -> object:
                return await draft_service(root).discard(session, draft.version_id)

            async def seal(session: AsyncSession, draft: Imported = draft) -> SealedVersion:
                return await seal_draft(session, draft.version_id, draft)

            changes = (discard, seal) if discard_first else (seal, discard)
            _, second = await overlapped(audited_engine, *changes)

            await db.rollback()
            items = await stored_items(db, draft.version_id)
            if discard_first:
                assert isinstance(second, LookupError)
                assert items == [] and await db.get(Dataset, draft.dataset_id) is None
            else:
                assert isinstance(second, DatasetDraftError) and second.reason == "not_a_draft"
                assert len(items) == 2
