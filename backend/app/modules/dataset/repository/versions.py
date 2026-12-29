"""Reading and changing dataset versions; every query names its columns.

The batches hold what tells the test set apart: the rows without an answer, the kinds of the
columns, the review and the restricted references. ``sealing_batches`` is the one query that
selects the classification, the review and the digests, for sealing and for changing a draft;
nothing here selects ``missing_answer_rows`` or a protected value, and ``missing_answer_count``
is only ever compared with zero (Hard Rule 6).
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import constant
from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion

__all__ = ["DatasetVersionRepository", "SealingBatchRow", "VersionFacts", "VersionRow", "is_sealed"]


@dataclass(frozen=True)
class VersionRow:
    """A version without its content; the salt stays out of the ``repr``."""

    version_id: uuid.UUID
    dataset_id: uuid.UUID
    version_no: int
    state: str
    content_digest: str | None
    digest_salt: str | None = field(repr=False)
    sealed_at: datetime | None


@dataclass(frozen=True)
class SealingBatchRow:
    """What sealing checks and covers of one batch; restricted, never returned to a caller."""

    batch_id: uuid.UUID
    source_ordinal: int
    source_digest: str
    record_path: str
    preprocessing_version: str
    item_count: int
    classification_manifest: Mapping[str, Any] = field(repr=False)
    content_digests: Mapping[str, Any] = field(repr=False)
    review_outcome: str = field(repr=False)
    review_basis: str = field(repr=False)
    public_column_facts: Mapping[str, Any] | None = field(repr=False)


@dataclass(frozen=True)
class VersionFacts:
    """What decides whether a version can be published.

    Attributes:
        sealed: Whether it is sealed.
        item_count: How many items its batches state.
        has_missing_answers: Whether any test record has no answer; not how many or which.
    """

    sealed: bool
    item_count: int
    has_missing_answers: bool


def is_sealed(version_id: uuid.UUID) -> ColumnElement[bool]:
    """Return a condition that holds while ``version_id`` is a sealed version."""
    return exists().where(DatasetVersion.id == version_id, DatasetVersion.state == "sealed")


class DatasetVersionRepository:
    """Queries and changes dataset versions in the caller's transaction.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def lock_draft(self, version_id: uuid.UUID) -> bool:
        """Lock a draft until the transaction ends; return whether it is one.

        Every change of a draft starts here, so two of them never overlap: the later one
        waits and then sees what the earlier one left. PostgreSQL locks the row, SQLite the
        file. No value changes.
        """
        locked = await self._db.scalar(
            update(DatasetVersion)
            .where(DatasetVersion.id == version_id, DatasetVersion.state == constant("draft"))
            .values(state="draft")
            .returning(DatasetVersion.id)
        )
        return locked is not None

    async def find(self, version_id: uuid.UUID) -> VersionRow | None:
        """Return a version as committed now, or ``None``."""
        row = (
            await self._db.execute(
                select(
                    DatasetVersion.id,
                    DatasetVersion.dataset_id,
                    DatasetVersion.version_no,
                    DatasetVersion.state,
                    DatasetVersion.content_digest,
                    DatasetVersion.digest_salt,
                    DatasetVersion.sealed_at,
                ).where(DatasetVersion.id == version_id)
            )
        ).one_or_none()
        return None if row is None else VersionRow(*row)

    async def state(self, version_id: uuid.UUID) -> str | None:
        """Return the state of a version as committed now, or ``None``."""
        found: str | None = await self._db.scalar(
            select(DatasetVersion.state).where(DatasetVersion.id == version_id)
        )
        return found

    async def sealing_batches(self, version_id: uuid.UUID) -> list[SealingBatchRow]:
        """Return the restricted facts of every batch in source order."""
        rows = await self._db.execute(
            select(
                DatasetImportBatch.id,
                DatasetImportBatch.source_ordinal,
                DatasetImportBatch.source_digest,
                DatasetImportBatch.record_path,
                DatasetImportBatch.preprocessing_version,
                DatasetImportBatch.item_count,
                DatasetImportBatch.classification_manifest,
                DatasetImportBatch.content_digests,
                DatasetImportBatch.review_outcome,
                DatasetImportBatch.review_basis,
                DatasetImportBatch.public_column_facts,
            )
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .order_by(DatasetImportBatch.source_ordinal)
        )
        return [SealingBatchRow(*row) for row in rows]

    async def item_counts(self, version_id: uuid.UUID) -> dict[uuid.UUID, int]:
        """Return how many items each batch really has; a batch without any is left out."""
        rows = await self._db.execute(
            select(DatasetItem.dataset_import_batch_id, func.count())
            .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .group_by(DatasetItem.dataset_import_batch_id)
        )
        return {batch_id: count for batch_id, count in rows}

    async def item_count(self, version_id: uuid.UUID) -> int:
        """Return the version's total as its batches state it."""
        total = await self._db.scalar(
            select(func.coalesce(func.sum(DatasetImportBatch.item_count), 0)).where(
                DatasetImportBatch.dataset_version_id == version_id
            )
        )
        return int(total or 0)

    async def facts(self, version_id: uuid.UUID) -> VersionFacts | None:
        """Return what publishing needs of a version in one statement, or ``None``."""
        of_version = DatasetImportBatch.dataset_version_id == version_id
        total = select(func.coalesce(func.sum(DatasetImportBatch.item_count), 0)).where(of_version)
        missing = exists().where(of_version, DatasetImportBatch.missing_answer_count > 0)
        row = (
            await self._db.execute(
                select(DatasetVersion.state, total.scalar_subquery(), missing).where(
                    DatasetVersion.id == version_id
                )
            )
        ).one_or_none()
        return None if row is None else VersionFacts(row[0] == "sealed", int(row[1]), bool(row[2]))

    async def item_ids(self, version_id: uuid.UUID) -> list[uuid.UUID]:
        """Return the identifiers of a version's items, by source file and row."""
        found = await self._db.scalars(
            select(DatasetItem.id)
            .join(DatasetImportBatch, DatasetImportBatch.id == DatasetItem.dataset_import_batch_id)
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .order_by(DatasetImportBatch.source_ordinal, DatasetItem.source_row_no)
        )
        return list(found)

    async def seal(self, version_id: uuid.UUID, content_digest: str, now: datetime) -> None:
        """Turn a locked draft into a sealed version; nothing below it can change afterwards."""
        await self._db.execute(
            update(DatasetVersion)
            .where(DatasetVersion.id == version_id, DatasetVersion.state == constant("draft"))
            .values(state="sealed", content_digest=content_digest, sealed_at=now)
        )
