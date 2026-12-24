"""Give a task a real dataset without sending a creation request (dataset-import design D6).

The files go through the real import of ``tests/factories/datasets.py``, so the public and
the protected half end up where production puts them. Only the sealing is written directly:
the real one adds an audit record, which nobody can delete and which keeps the account it
names, and most tests here share a database without resetting the audit schema.
"""

import tempfile
import uuid
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetVersion
from app.modules.task.models import Task
from tests.factories.datasets import SourceFile, import_draft, source_file, stored_items
from tests.integration.dataset_rows import DIGEST, WHEN
from tests.support.search_texts import prepare_search_texts

__all__ = ["BoundDataset", "bind_dataset", "write_dataset"]


@dataclass(frozen=True)
class BoundDataset:
    """A dataset version and the identifiers of its items, in source order."""

    version_id: uuid.UUID
    items: tuple[uuid.UUID, ...] = ()


@contextmanager
def _storage_root() -> Iterator[Path]:
    """Yield an empty directory without a symlink in its path, which the storage refuses."""
    with tempfile.TemporaryDirectory() as root:
        yield Path(root).resolve()


async def write_dataset(
    db: AsyncSession,
    user_id: uuid.UUID,
    *,
    rows: int = 100,
    files: Sequence[SourceFile] | None = None,
    sealed: bool = True,
) -> BoundDataset:
    """Import and commit a dataset nobody uses yet.

    Args:
        db: The test session; committed.
        user_id: Who imports it.
        rows: How many records of one public column it has, unless ``files`` are given.
        files: The source files.
        sealed: Whether the version is sealed; a draft otherwise.
    """
    sent = files or [
        source_file([{"text": f"text {row}"} for row in range(1, rows + 1)], public=["text"])
    ]
    with _storage_root() as root:
        version_id = (await import_draft(db, root, user_id, sent)).version_id
    if sealed:
        await db.execute(
            update(DatasetVersion)
            .where(DatasetVersion.id == version_id)
            .values(state="sealed", content_digest=DIGEST, sealed_at=WHEN)
        )
    items = tuple(item.item_id for item in await stored_items(db, version_id))
    await db.commit()
    return BoundDataset(version_id, items)


async def bind_dataset(
    db: AsyncSession,
    task_id: uuid.UUID,
    *,
    rows: int = 100,
    files: Sequence[SourceFile] | None = None,
    prepared: bool = True,
) -> BoundDataset:
    """Bind a new sealed dataset to a task and commit; see ``write_dataset``.

    The task's ``updated_at`` stays, so the test's own times and ``revision`` hold. The search
    texts are prepared unless ``prepared`` is ``False``, as a publication before it would have
    left them, so that a test of something else publishes with the lock held all the time.
    """
    task = await db.get_one(Task, task_id)
    dataset = await write_dataset(db, task.created_by_user_id, rows=rows, files=files)
    await db.execute(
        update(Task)
        .where(Task.id == task_id)
        .values(dataset_version_id=dataset.version_id, updated_at=Task.updated_at)
    )
    await db.commit()
    if prepared:
        await prepare_search_texts(db, task_id)
    return dataset
