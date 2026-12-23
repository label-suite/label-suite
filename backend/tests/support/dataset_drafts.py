"""Drafts for the dataset tests: files with every kind of column, and the services on them.

Every dataset comes from a real import; the values that would be protected carry ``CANARY``.
"""

import dataclasses
import uuid
from collections.abc import Sequence
from pathlib import Path

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.errors import DatasetDraftError, DraftErrorReason
from app.modules.dataset.service.drafts import DatasetDraftService
from app.modules.dataset.service.sealing import DatasetSealingService, SealedVersion
from tests.factories.datasets import (
    DIGEST_KEY,
    Imported,
    SourceFile,
    StoredItem,
    import_service,
    source_file,
    upload,
)


def draft_file(letter: str, rows: int = 2) -> SourceFile:
    """Return a file with every kind of column, its values marked by ``letter``."""
    return source_file(
        [
            {
                "text": f"{letter}{row}",
                "note": f"note {letter}{row}",
                "gold": f"CANARY-{letter}{row}",
                "split": "test",
                "name": f"CANARY-person-{letter}{row}",
            }
            for row in range(1, rows + 1)
        ],
        public=["text", "note"],
        answer=["gold"],
        split=["split"],
        other=["name"],
        name=f"{letter}.json",
        evidence=(f"{letter}.md", f"document {letter}".encode()),
    )


def draft_service(root: Path, page_rows: int = 5_000) -> DatasetDraftService:
    return DatasetDraftService(import_service(root), DIGEST_KEY, page_rows=page_rows)


async def open_successor(
    db: AsyncSession,
    root: Path,
    base: Imported,
    kept: Sequence[int],
    files: Sequence[SourceFile] = (),
) -> uuid.UUID:
    """Open a successor, commit, and leave it a draft."""
    if not files:
        version_id = await draft_service(root).open_successor(
            db, base.version_id, kept, None, None, base.context
        )
        await db.commit()
        return version_id
    imports, sent = import_service(root), upload(files)
    with await imports.prepare(sent.files, sent.plan) as prepared:
        stored = await imports.store(prepared, sent.evidence, base.dataset_id)
        version_id = await draft_service(root).open_successor(
            db, base.version_id, kept, prepared, stored, base.context
        )
        await db.commit()
        stored.retain()
    return version_id


async def seal_draft(db: AsyncSession, version_id: uuid.UUID, imported: Imported) -> SealedVersion:
    context = imported.context.for_sealing()
    return await DatasetSealingService(DIGEST_KEY).seal(db, version_id, context)


async def refused_draft(action: object, db: AsyncSession) -> DraftErrorReason:
    with pytest.raises(DatasetDraftError) as caught:
        await action  # type: ignore[misc]
    await db.rollback()
    assert "CANARY" not in repr(caught.value) and caught.value.__context__ is None
    return caught.value.reason


def without_ids(items: Sequence[StoredItem]) -> list[StoredItem]:
    return [dataclasses.replace(item, item_id=uuid.UUID(int=0)) for item in items]
