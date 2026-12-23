"""Reading the public half of a version: its source files, public columns and public records.

The classification names the protected columns as well, so it is never selected whole: the
database cuts the ``public`` list out of it (``json_member_as_text``) and nothing else leaves it.
Only ``sources`` selects a file's name and size, which the editing of a draft's basic data may
show (spec 05-03, #1200); ``kept_batches`` needs the size as well, for the limit of them all.
"""

import json
import uuid
from collections.abc import AsyncGenerator, Collection
from dataclasses import dataclass, field

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.models import DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.repository.json_text import (
    json_as_text,
    json_member_as_text,
    read_member_text,
)

__all__ = ["KeptBatch", "PublicBatch", "PublicContentRepository", "PublicRow", "SourceFacts"]


@dataclass(frozen=True)
class SourceFacts:
    """One source file as the editing of a draft shows it."""

    ordinal: int
    name: str = field(repr=False)
    byte_size: int
    item_count: int


@dataclass(frozen=True)
class KeptBatch:
    """What a new file has to fit of one source file; neither its name nor a column's."""

    ordinal: int
    item_count: int
    byte_size: int
    columns: str = field(repr=False)


@dataclass(frozen=True)
class PublicBatch:
    """One source file that has records, with the columns declared public in it, in order."""

    batch_id: uuid.UUID
    ordinal: int
    public: tuple[str, ...] = field(repr=False)


@dataclass(frozen=True)
class PublicRow:
    """One item's public part as JSON text."""

    item_id: uuid.UUID
    row_no: int
    payload: str = field(repr=False)


def _public_names(text: str | None) -> tuple[str, ...]:
    names = None if text is None else json.loads(read_member_text(text))
    if not isinstance(names, list) or not all(isinstance(name, str) for name in names):
        raise RuntimeError("a stored classification cannot be read")
    return tuple(names)


class PublicContentRepository:
    """Reads public content only.

    Args:
        db: The caller's session.
    """

    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def version_no(self, version_id: uuid.UUID) -> int | None:
        """Return a version's number, or ``None`` when there is no such version."""
        return await self._db.scalar(
            select(DatasetVersion.version_no).where(DatasetVersion.id == version_id)
        )

    async def dataset_of(self, version_id: uuid.UUID) -> uuid.UUID | None:
        """Return the dataset of a version, or ``None`` when there is no such version."""
        return await self._db.scalar(
            select(DatasetVersion.dataset_id).where(DatasetVersion.id == version_id)
        )

    async def kept_batches(self, version_id: uuid.UUID) -> list[KeptBatch]:
        """Return what new files have to fit of every source file, in source order.

        Of the content digests only the one of the column names is taken.
        """
        dialect = self._db.get_bind().dialect.name
        rows = await self._db.execute(
            select(
                DatasetImportBatch.source_ordinal,
                DatasetImportBatch.item_count,
                DatasetImportBatch.source_byte_size,
                json_member_as_text(DatasetImportBatch.content_digests, "columns", dialect),
            )
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .order_by(DatasetImportBatch.source_ordinal)
        )
        return [
            KeptBatch(ordinal, count, size, json.loads(read_member_text(columns)))
            for ordinal, count, size, columns in rows
        ]

    async def sources(self, version_id: uuid.UUID) -> list[SourceFacts]:
        """Return every source file of a version in source order, those without records too."""
        rows = await self._db.execute(
            select(
                DatasetImportBatch.source_ordinal,
                DatasetImportBatch.source_name,
                DatasetImportBatch.source_byte_size,
                DatasetImportBatch.item_count,
            )
            .where(DatasetImportBatch.dataset_version_id == version_id)
            .order_by(DatasetImportBatch.source_ordinal)
        )
        return [SourceFacts(*row) for row in rows]

    async def batches(
        self, version_id: uuid.UUID, ordinals: Collection[int] | None = None
    ) -> list[PublicBatch]:
        """Return the source files with records, in source order, with their public columns.

        Args:
            version_id: The version.
            ordinals: Only these source orders, or ``None`` for all of them.

        Raises:
            RuntimeError: A stored classification has no such list; the message says no more.
        """
        dialect = self._db.get_bind().dialect.name
        query = select(
            DatasetImportBatch.id,
            DatasetImportBatch.source_ordinal,
            json_member_as_text(DatasetImportBatch.classification_manifest, "public", dialect),
        ).where(
            DatasetImportBatch.dataset_version_id == version_id, DatasetImportBatch.item_count > 0
        )
        if ordinals is not None:
            query = query.where(DatasetImportBatch.source_ordinal.in_(ordinals))
        rows = await self._db.execute(query.order_by(DatasetImportBatch.source_ordinal))
        return [
            PublicBatch(batch_id, ordinal, _public_names(names))
            for batch_id, ordinal, names in rows
        ]

    async def first_item(self, batch_id: uuid.UUID) -> PublicRow | None:
        """Return the first record of a source file, reading one row."""
        row = (
            await self._db.execute(
                select(
                    DatasetItem.id,
                    DatasetItem.source_row_no,
                    json_as_text(DatasetItem.public_payload),
                )
                .where(DatasetItem.dataset_import_batch_id == batch_id)
                .order_by(DatasetItem.source_row_no)
                .limit(1)
            )
        ).one_or_none()
        return None if row is None else PublicRow(*row)

    async def public_pages(
        self, batch_id: uuid.UUID, max_rows: int, max_length: int
    ) -> AsyncGenerator[list[PublicRow]]:
        """Read the public part of a batch in row order, in pages of bounded size.

        The lengths are read before the records, so that a page is known to fit before it is
        fetched. No query returns more than ``max_rows`` rows, and no more lengths are held.

        Args:
            batch_id: The batch.
            max_rows: The most items of a page.
            max_length: The most characters of a page, unless one item alone has more.
        """
        sizes = await self._lengths(batch_id, 0, max_rows)
        while sizes:
            end, held = 0, 0
            while end < len(sizes):
                held += sizes[end][1]
                if end > 0 and held > max_length:
                    break
                end += 1
            yield await self._public_page(batch_id, sizes[0][0], sizes[end - 1][0])
            sizes = [*sizes[end:], *await self._lengths(batch_id, sizes[-1][0], end)]

    async def _lengths(self, batch_id: uuid.UUID, after: int, limit: int) -> list[tuple[int, int]]:
        """Return the row and the length of the next ``limit`` items after a row, in order."""
        rows = await self._db.execute(
            select(DatasetItem.source_row_no, func.length(json_as_text(DatasetItem.public_payload)))
            .where(
                DatasetItem.dataset_import_batch_id == batch_id, DatasetItem.source_row_no > after
            )
            .order_by(DatasetItem.source_row_no)
            .limit(limit)
        )
        return [(row_no, length) for row_no, length in rows]

    async def _public_page(self, batch_id: uuid.UUID, first: int, last: int) -> list[PublicRow]:
        rows = await self._db.execute(
            select(
                DatasetItem.id,
                DatasetItem.source_row_no,
                json_as_text(DatasetItem.public_payload),
            )
            .where(
                DatasetItem.dataset_import_batch_id == batch_id,
                DatasetItem.source_row_no.between(first, last),
            )
            .order_by(DatasetItem.source_row_no)
        )
        return [PublicRow(*row) for row in rows]
