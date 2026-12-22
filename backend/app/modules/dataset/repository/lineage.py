"""What a project leader may know of where a version came from; every column is named.

The restricted columns of a batch (its stored files, salts, classification, review, content
digests and the records without an answer) are never selected here (Hard Rule 6), nor are the
file name and size, which only the editing of a draft's basic data may show (spec 05-03, #1200).
"""

import uuid
from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.modules.dataset.models import DatasetImportBatch, DatasetVersion

__all__ = ["DatasetLineageRepository", "SourceLineage", "VersionLineage"]


@dataclass(frozen=True)
class SourceLineage:
    """One source file of a version, without its name and size."""

    ordinal: int
    digest: str
    record_path: str = field(repr=False)
    preprocessing_version: str
    item_count: int


@dataclass(frozen=True)
class VersionLineage:
    """A version and its source files in source order."""

    version_id: uuid.UUID
    dataset_id: uuid.UUID
    version_no: int
    parent_version_no: int | None
    state: str
    digest: str | None
    created_at: datetime
    sealed_at: datetime | None
    sources: tuple[SourceLineage, ...]


class DatasetLineageRepository:
    """Reads the lineage of one version.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def lineage(self, version_id: uuid.UUID) -> VersionLineage | None:
        """Return a version with its sources, or ``None`` when there is no such version."""
        parent = aliased(DatasetVersion)
        version = (
            await self._db.execute(
                select(
                    DatasetVersion.id,
                    DatasetVersion.dataset_id,
                    DatasetVersion.version_no,
                    parent.version_no,
                    DatasetVersion.state,
                    DatasetVersion.content_digest,
                    DatasetVersion.created_at,
                    DatasetVersion.sealed_at,
                )
                .outerjoin(parent, parent.id == DatasetVersion.parent_version_id)
                .where(DatasetVersion.id == version_id)
            )
        ).one_or_none()
        if version is None:
            return None
        sources = await self._db.execute(
            select(
                DatasetImportBatch.source_ordinal,
                DatasetImportBatch.source_digest,
                DatasetImportBatch.record_path,
                DatasetImportBatch.preprocessing_version,
                DatasetImportBatch.item_count,
            )
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .order_by(DatasetImportBatch.source_ordinal)
        )
        return VersionLineage(*version, tuple(SourceLineage(*source) for source in sources))
