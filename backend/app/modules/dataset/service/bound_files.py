"""Checking the imported files of a draft that stay when its dataset or its columns change (#1200).

The files were read when they were imported and a sealed version cannot change, so nothing is
opened again: the version says how many records, how many bytes and which columns there are. What
only the values can tell, a column that has to have one everywhere now or the fields inside a
conversation, is looked up in the public records, a page at a time, and only when it is asked.

A column that is not there and one that is protected get the same code at the same place: two
answers would tell which columns are protected (Hard Rule 6).
"""

import uuid
from collections.abc import Collection, Sequence
from contextlib import aclosing
from dataclasses import dataclass, field, replace

from anyio import to_thread
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.dataset.classification import (
    ColumnNeeds,
    DatasetProblem,
    NamedColumn,
    NestedFields,
)
from app.modules.dataset.import_plan import KeptFiles
from app.modules.dataset.prepared_import import MAX_PROBLEMS_PER_CODE
from app.modules.dataset.reading_rules import is_missing
from app.modules.dataset.repository import PublicBatch, PublicContentRepository, PublicRow
from app.modules.dataset.service.importing import WRITE_BATCH_BYTES, WRITE_BATCH_ROWS
from app.modules.dataset.service.version_preview import shared_public_columns, stored_members
from app.modules.dataset.service.whole_version import whole_version

__all__ = [
    "KeptCheck",
    "KeptScan",
    "check_kept",
    "check_version",
    "kept_files",
    "usable_columns",
]


@dataclass(frozen=True)
class KeptScan:
    """What the values of the kept files have to be asked.

    Attributes:
        filled: The columns that need a value in every record from now on. One that needed it
            before was checked then.
        known_nested: The needed fields inside a column that are known to occur, because they
            were looked up before and no file goes; ``None`` looks them up now.
        is_whole: No new file follows, so a field that is nowhere here is nowhere at all.
    """

    filled: tuple[NamedColumn, ...] = ()
    known_nested: frozenset[str] | None = field(default=None, repr=False)
    is_whole: bool = False

    def reads_values(self, needs: ColumnNeeds) -> bool:
        """Return whether answering takes a walk through the records."""
        return bool(self.filled) or (needs.nested is not None and self.known_nested is None)


@dataclass(frozen=True)
class KeptCheck:
    """The kept files after their check.

    Attributes:
        kept: The files, with the fields found inside the needed column.
        public: The columns that are public in every kept file with records, in the order of
            the first one.
        problems: What does not fit: the columns first, then the records.
    """

    kept: KeptFiles
    public: tuple[str, ...] = field(repr=False)
    problems: tuple[DatasetProblem, ...]


async def kept_files(
    db: AsyncSession, version_id: uuid.UUID | None, ordinals: Collection[int]
) -> KeptFiles:
    """Return the facts of the source files to keep; reads neither a name nor a record.

    Args:
        db: The caller's session; only read.
        version_id: The version the task is bound to, or ``None`` for a task without one.
        ordinals: The source orders to keep. One the version does not have is left out, so the
            caller compares ``KeptFiles.ordinals`` with what it asked for.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
        LookupError: There is no such version, a bug in the caller.
        sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
    """
    if version_id is None:
        return KeptFiles()
    contents = PublicContentRepository(db)
    async with whole_version(db, version_id):
        dataset_id = await contents.dataset_of(version_id)
        if dataset_id is None:
            raise LookupError("unknown_dataset_version")
        batches = await contents.kept_batches(version_id)
    kept = [batch for batch in batches if batch.ordinal in ordinals]
    return KeptFiles(
        dataset_id=dataset_id,
        version_id=version_id,
        ordinals=tuple(batch.ordinal for batch in kept),
        source_count=len(batches),
        record_count=sum(batch.item_count for batch in kept),
        byte_size=sum(batch.byte_size for batch in kept),
        columns=next((batch.columns for batch in kept if batch.item_count), None),
    )


async def usable_columns(
    db: AsyncSession, version_id: uuid.UUID, ordinals: Collection[int] | None = None
) -> tuple[str, ...]:
    """Return the columns a task may use of a version: public in every file with records.

    Args:
        db: The caller's session; only read.
        version_id: The version the task is bound to.
        ordinals: Only the files of these source orders, or ``None`` for all of them.

    Returns:
        The columns in the order of the first file with records.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
        sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
    """
    async with whole_version(db, version_id):
        batches = await PublicContentRepository(db).batches(version_id, ordinals)
    return shared_public_columns(batches)


class _Look:
    """Goes through the public records for missing values and fields inside one column."""

    def __init__(self, filled: Sequence[NamedColumn], nested: NestedFields | None) -> None:
        self._filled = filled
        self._nested = nested
        self._empty: dict[str, NamedColumn] = {}
        self._rows: list[DatasetProblem] = []
        self.found: set[str] = set()

    @property
    def is_done(self) -> bool:
        """Whether another record could not change the answer."""
        if len(self._rows) >= MAX_PROBLEMS_PER_CODE:
            return True
        return not self._filled and self._nothing_left_to_find()

    def _nothing_left_to_find(self) -> bool:
        return self._nested is None or self.found >= {each.name for each in self._nested.fields}

    def take(self, ordinal: int, page: Sequence[PublicRow]) -> None:
        """Look at a page of records; blocking, so it runs in a thread."""
        for row in page:
            if self.is_done:
                return
            names, values, _ = stored_members(row.payload)
            record = dict(zip(names, values, strict=True))
            empty = [need for need in self._filled if is_missing(record.get(need.name))]
            if empty:
                self._empty.update((need.name, need) for need in empty)
                path = ("kept", ordinal, "records", row.row_no)
                self._rows.append(DatasetProblem(path, "missing_value"))
            if self._nested is not None and not self._nothing_left_to_find():
                self._look_inside(record.get(self._nested.column), self._nested)

    def _look_inside(self, value: object, nested: NestedFields) -> None:
        for item in value if isinstance(value, list) else ():
            if isinstance(item, dict):
                self.found.update(each.name for each in nested.fields if each.name in item)

    def problems(self) -> list[DatasetProblem]:
        """Return each column with a missing value, then the first records without one."""
        columns = [need for need in self._filled if need.name in self._empty]
        return [*(DatasetProblem(need.path, "missing_value") for need in columns), *self._rows]


async def _look(
    contents: PublicContentRepository, batches: Sequence[PublicBatch], look: _Look
) -> None:
    for batch in batches:
        pages = contents.public_pages(batch.batch_id, WRITE_BATCH_ROWS, WRITE_BATCH_BYTES)
        async with aclosing(pages):
            async for page in pages:
                await to_thread.run_sync(look.take, batch.ordinal, page)
                if look.is_done:
                    return


async def check_kept(
    db: AsyncSession, kept: KeptFiles, needs: ColumnNeeds, scan: KeptScan
) -> KeptCheck:
    """Check that the kept files have what the task needs of their columns.

    When ``scan.reads_values(needs)``, take a place among ``MAX_CONCURRENT_SCANS`` before
    calling it, and hold no connection while waiting for one.

    Args:
        db: The caller's session; only read.
        kept: The files to keep.
        needs: What the task needs; ``existing`` and ``nested`` count here.
        scan: What to ask the values.

    Returns:
        The files and every problem: ``not_a_column`` for a column that is not public in all
        of them, or for a field that is nowhere; ``missing_value`` once per column and for the
        first ``MAX_PROBLEMS_PER_CODE`` records. Files without records have no columns to check.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
        sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
    """
    known = scan.known_nested or frozenset()
    if kept.version_id is None or kept.columns is None:
        return KeptCheck(replace(kept, nested_found=known), (), ())
    async with whole_version(db, kept.version_id):
        batches = await PublicContentRepository(db).batches(kept.version_id, kept.ordinals)
        return await _look_for_problems(db, kept, batches, needs, scan)


async def check_version(
    db: AsyncSession, version_id: uuid.UUID, needs: ColumnNeeds, scan: KeptScan
) -> KeptCheck:
    """Check all files of a version the way ``check_kept`` does, for a save that keeps them.

    It selects nothing of the files but their public columns; of ``KeptCheck.kept`` only the
    version and the fields found are filled in.

    Raises:
        DatasetVersionGoneError: The version lost its content meanwhile.
        sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
    """
    async with whole_version(db, version_id):
        batches = await PublicContentRepository(db).batches(version_id)
        kept = KeptFiles(version_id=version_id)
        return await _look_for_problems(db, kept, batches, needs, scan)


async def _look_for_problems(
    db: AsyncSession,
    kept: KeptFiles,
    batches: Sequence[PublicBatch],
    needs: ColumnNeeds,
    scan: KeptScan,
) -> KeptCheck:
    public = shared_public_columns(batches)
    absent = [
        DatasetProblem(need.path, "not_a_column")
        for need in needs.existing
        if need.name not in public
    ]
    if absent:
        return KeptCheck(kept, public, tuple(absent))
    look = _Look(scan.filled, needs.nested if scan.known_nested is None else None)
    if scan.reads_values(needs):
        await _look(PublicContentRepository(db), batches, look)
    found = (scan.known_nested or frozenset()) | look.found
    problems = look.problems()
    if not problems and needs.nested is not None and scan.is_whole:
        problems = [
            DatasetProblem(need.path, "not_a_column")
            for need in needs.nested.fields
            if need.name not in found
        ]
    return KeptCheck(replace(kept, nested_found=frozenset(found)), public, tuple(problems))
