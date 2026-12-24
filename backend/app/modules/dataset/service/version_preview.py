"""What the editing of a draft may read of an imported version: its public part (#1200).

``version_preview`` walks every public record once, a page at a time, because the kinds of value
and the missing ones are those of all records; nothing of it is stored. It is pure reading and
parsing, so the caller limits how many run at once (``MAX_CONCURRENT_SCANS``) and each page is
parsed in a thread. ``first_public_record`` reads a single row and nothing of the source files.

A column counts as public only when every source file with records has it as one. A column that
is not is left out without a word (Hard Rule 6), and so is one whose name cannot be sent, which
no task can use either.
"""

import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass, field, replace

from anyio import to_thread
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.column_profiles import (
    ColumnProfile,
    ColumnProfiler,
    ThreadColumn,
    is_sendable,
    thread_shape,
)
from app.modules.dataset.json_object import ObjectMembers, read_flat_object, read_object
from app.modules.dataset.repository import (
    PublicBatch,
    PublicContentRepository,
    PublicRow,
    SourceFacts,
)
from app.modules.dataset.service.importing import WRITE_BATCH_BYTES, WRITE_BATCH_ROWS
from app.modules.dataset.service.whole_version import whole_version

__all__ = [
    "MAX_CONCURRENT_SCANS",
    "PREVIEW_RECORDS",
    "SHAPED_RECORDS",
    "PreviewRecord",
    "PublicRecord",
    "VersionPreview",
    "first_public_record",
    "shared_public_columns",
    "stored_members",
    "version_preview",
]

MAX_CONCURRENT_SCANS = 2
"""How many scans of imported content run at once in a process, apart from the imports."""
PREVIEW_RECORDS = 3
"""How many records are given with their content; there is no way to ask for another."""
SHAPED_RECORDS = 20
"""How many records the detection of a conversation looks at."""


@dataclass(frozen=True)
class PreviewRecord:
    """The public columns of one record as a JSON object in the file's own writing."""

    source_ordinal: int
    row_no: int
    content: str = field(repr=False)


@dataclass(frozen=True)
class VersionPreview:
    """The public part of a version.

    Attributes:
        version_no: Its number.
        sources: Its source files in source order.
        columns: Every public column with what all records have in it, in the order of the
            first file with records.
        records: The first ``PREVIEW_RECORDS`` records.
        shapes: The first ``SHAPED_RECORDS`` records without a value.
    """

    version_no: int
    sources: tuple[SourceFacts, ...]
    columns: tuple[ColumnProfile, ...]
    records: tuple[PreviewRecord, ...]
    shapes: tuple[tuple[ThreadColumn, ...], ...]


@dataclass(frozen=True)
class PublicRecord:
    """The first record with the wanted columns that are public, in the source file's order."""

    columns: tuple[str, ...] = field(repr=False)
    content: str = field(repr=False)


def shared_public_columns(batches: Sequence[PublicBatch]) -> tuple[str, ...]:
    """Return the columns every batch has as public ones, in the order of the first."""
    if not batches:
        return ()
    first, *others = batches
    shared = set(first.public).intersection(*(batch.public for batch in others))
    return tuple(name for name in first.public if name in shared and is_sendable(name))


def stored_members(payload: str) -> ObjectMembers:
    """Decode a stored record, which was checked when it was imported."""
    found = read_flat_object(payload, 0) if payload.count("{") == 1 else None
    return (found or read_object(payload, 0))[0]


def _content(record: ObjectMembers, columns: Collection[str]) -> str:
    names, _, members = record
    kept = (text for name, text in zip(names, members, strict=True) if name in columns)
    return "{" + ",".join(kept) + "}"


def _shape(record: ObjectMembers, columns: Collection[str]) -> tuple[ThreadColumn, ...]:
    """Return a record's shape, without the fields whose name cannot be sent."""
    names, values, _ = record
    kept = [(n, v) for n, v in zip(names, values, strict=True) if n in columns]
    return tuple(
        replace(
            column,
            fields=None
            if column.fields is None
            else tuple(each for each in column.fields if is_sendable(each.name)),
        )
        for column in thread_shape([name for name, _ in kept], [value for _, value in kept])
    )


class _Scan:
    """Collects a preview from the pages of a version, in source and row order."""

    def __init__(self, columns: tuple[str, ...]) -> None:
        self._columns = frozenset(columns)
        self.profiler = ColumnProfiler(columns)
        self.records: list[PreviewRecord] = []
        self.shapes: list[tuple[ThreadColumn, ...]] = []

    def take(self, ordinal: int, page: Sequence[PublicRow]) -> None:
        """Count a page of records; blocking, so it runs in a thread."""
        for row in page:
            record = stored_members(row.payload)
            if len(self.records) < PREVIEW_RECORDS:
                content = _content(record, self._columns)
                self.records.append(PreviewRecord(ordinal, row.row_no, content))
            if len(self.shapes) < SHAPED_RECORDS:
                self.shapes.append(_shape(record, self._columns))
            self.profiler.add(ordinal, row.row_no, *record)


async def version_preview(db: AsyncSession, version_id: uuid.UUID) -> VersionPreview | None:
    """Return the public part of a version; it reads every public record.

    Take a place among ``MAX_CONCURRENT_SCANS`` before calling it, and hold no connection
    while waiting for one.

    Args:
        db: The caller's session; only read.
        version_id: The version the task is bound to now.

    Returns:
        The preview, or ``None`` when there is no such version.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
        sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
    """
    async with whole_version(db, version_id):
        return await _preview(PublicContentRepository(db), version_id)


async def _preview(
    contents: PublicContentRepository, version_id: uuid.UUID
) -> VersionPreview | None:
    version_no = await contents.version_no(version_id)
    if version_no is None:
        return None
    sources = await contents.sources(version_id)
    batches = await contents.batches(version_id)
    scan = _Scan(shared_public_columns(batches))
    for batch in batches:
        async for page in contents.public_pages(
            batch.batch_id, WRITE_BATCH_ROWS, WRITE_BATCH_BYTES
        ):
            await to_thread.run_sync(scan.take, batch.ordinal, page)
    return VersionPreview(
        version_no,
        tuple(sources),
        scan.profiler.profiles(),
        tuple(scan.records),
        tuple(scan.shapes),
    )


async def first_public_record(
    db: AsyncSession, version_id: uuid.UUID, columns: Collection[str]
) -> PublicRecord | None:
    """Return the first record of a version with some of its public columns.

    Args:
        db: The caller's session; only read.
        version_id: The version the task is bound to now.
        columns: The columns wanted; one that is not public is left out.

    Returns:
        The record, or ``None`` when the version has none.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
        sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
    """
    contents = PublicContentRepository(db)
    async with whole_version(db, version_id):
        batches = await contents.batches(version_id)
        row = await contents.first_item(batches[0].batch_id) if batches else None
    if row is None:
        return None
    kept = tuple(name for name in shared_public_columns(batches) if name in columns)
    return PublicRecord(kept, _content(stored_members(row.payload), kept))
