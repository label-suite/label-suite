"""Reading and checking every file of an import before anything is written.

``prepare_import`` turns the files into ``PreparedImport``: the split records wait in unnamed
files, the content digests are taken, and the platform's own record count is known. A refused
import leaves nothing behind. Everything here blocks, so a service runs it in a thread.
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from contextlib import closing
from dataclasses import dataclass, field
from types import TracebackType
from typing import Self

from pydantic import SecretStr

from app.modules.dataset.classification import (
    ColumnNeeds,
    DatasetProblem,
    ItemParts,
    RecordSplitter,
    check_columns,
)
from app.modules.dataset.column_facts import ColumnFacts, ColumnFactsScan
from app.modules.dataset.digests import ContentDigester, columns_digest
from app.modules.dataset.errors import DatasetImportRefusedError
from app.modules.dataset.import_plan import FilePlan, ImportPlan, KeptFiles, UploadedFile
from app.modules.dataset.reading_rules import MAX_RECORDS, MIN_RECORDS, record_path
from app.modules.dataset.record_reader import (
    DatasetFileError,
    ReadLimits,
    RecordBudget,
    RecordProblem,
    SourceRecord,
    iter_records,
)
from app.modules.dataset.row_spool import RowSpool

__all__ = [
    "MAX_MISSING_ANSWER_ROWS",
    "MAX_PROBLEMS",
    "MAX_PROBLEMS_PER_CODE",
    "PreparedFile",
    "PreparedImport",
    "ordered_problems",
    "prepare_import",
]

MAX_PROBLEMS_PER_CODE = 20
"""The most problems of one code reported for one file."""
MAX_PROBLEMS = 200
"""The most problems reported for one import."""
MAX_MISSING_ANSWER_ROWS = 50
"""The most rows without an answer remembered for one file; their number is always exact."""

_SHARED = ("too_many_files", "total_too_large", "too_many_records", "too_few_records")


@dataclass(frozen=True)
class PreparedFile:
    """One file that was read and passed; its records wait in ``spool``.

    Attributes:
        upload: The received file.
        plan: What was declared for it.
        item_count: How many records it holds.
        content_digests: What ``content_digests`` stores.
        missing_answer_count: Test records without an answer.
        missing_answer_rows: The rows of the first of them.
        column_facts: What all of its records have in each public column.
        spool: The split records in row order.
    """

    upload: UploadedFile
    plan: FilePlan
    item_count: int
    content_digests: dict[str, str] = field(repr=False)
    missing_answer_count: int = field(repr=False)
    missing_answer_rows: tuple[int, ...] = field(repr=False)
    column_facts: Mapping[str, ColumnFacts] = field(repr=False)
    spool: RowSpool = field(repr=False)


class PreparedImport:
    """Every file of an import, read and checked; close it to drop the waiting records.

    Attributes:
        files: The files in source order.
        record_path: Where the records were, as stored with every batch.
    """

    def __init__(self, files: Sequence[PreparedFile], path: str) -> None:
        self.files = tuple(files)
        self.record_path = path

    @property
    def item_count(self) -> int:
        """How many records all files hold: the platform's own count."""
        return sum(file.item_count for file in self.files)

    @property
    def public_columns(self) -> tuple[str, ...]:
        """The public columns in the order declared for the first file with records."""
        return next((f.plan.classification.public for f in self.files if f.item_count), ())

    def __enter__(self) -> Self:
        """Return the import itself."""
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        """Close every waiting file."""
        self.close()

    def close(self) -> None:
        """Delete the waiting records; closing again does nothing."""
        for file in self.files:
            file.spool.close()


def _rank(problem: DatasetProblem) -> tuple[int, int, int]:
    first, *rest = problem.path
    if problem.code in _SHARED:
        return 0, 0, 0
    if first != "sources":
        return 1, 0 if first == "payload" else 1, 0
    file_no = rest[0] if rest and isinstance(rest[0], int) else 0
    if len(rest) < 3:
        return 2, file_no, 0
    row_no = rest[2] if isinstance(rest[2], int) else 0
    return 3, file_no, row_no


def ordered_problems(problems: Sequence[DatasetProblem]) -> list[DatasetProblem]:
    """Return at most ``MAX_PROBLEMS``: the whole import, declarations, files, then records."""
    return sorted(problems, key=_rank)[:MAX_PROBLEMS]


class _FileReading:
    """Reads one file into a spool, collecting its problems.

    Args:
        file_no: The file's position, from 0.
        upload: The received file.
        plan: What was declared for it.
        whole: The whole import's declarations.
        key: The platform's digest key.
    """

    def __init__(
        self, file_no: int, upload: UploadedFile, plan: FilePlan, whole: ImportPlan, key: SecretStr
    ) -> None:
        self._file_no = file_no
        self._upload = upload
        self._plan = plan
        self._whole = whole
        self._key = key
        self._digester = ContentDigester(key)
        self._facts = ColumnFactsScan(plan.classification.public)
        self._codes: Counter[str] = Counter()
        self._missing_rows: list[int] = []
        self._missing = 0
        self.spool = RowSpool()
        self.columns: dict[str, None] = {}
        self.problems: list[DatasetProblem] = []
        self.item_count = 0
        self.nested_found: set[str] = set()
        """The names of ``needs.nested`` that some object of this file has."""
        self.incomplete = False
        """Some of the file could not be read, so its columns are not all known."""

    def read(self, limits: ReadLimits) -> None:
        """Read every record; a broken file ends the reading, a bad record does not."""
        splitter = RecordSplitter(self._plan.classification, self._whole.needs, self._file_no)
        source = self._whole.record_source
        try:
            with closing(
                iter_records(self._upload.stream, source, limits, self.columns)
            ) as records:
                for record in records:
                    self._take(record, splitter)
        except DatasetFileError as error:
            self.incomplete = True
            self._add(self._file_problem(error))

    def _take(self, record: SourceRecord | RecordProblem, splitter: RecordSplitter) -> None:
        self.item_count += 1
        if isinstance(record, RecordProblem):
            self.incomplete = True
            path = ("sources", self._file_no, "records", record.row_no)
            self._add(DatasetProblem(path, record.code))
            return
        self._look_inside(record)
        parts = splitter.split(record)
        if isinstance(parts, DatasetProblem):
            self._add(parts)
        else:
            self._keep(record, parts)

    def _look_inside(self, record: SourceRecord) -> None:
        """Note which of the needed fields the objects in the record's list have."""
        nested = self._whole.needs.nested
        if nested is None or len(self.nested_found) == len(nested.fields):
            return
        if nested.column not in record.names:
            return
        items = record.values[record.names.index(nested.column)]
        for item in items if isinstance(items, list) else ():
            if isinstance(item, dict):
                self.nested_found.update(f.name for f in nested.fields if f.name in item)

    def _file_problem(self, error: DatasetFileError) -> DatasetProblem:
        if error.code == "too_many_records":
            return DatasetProblem(("sources",), error.code)
        if error.row_no is None:
            return DatasetProblem(("sources", self._file_no), error.code)
        return DatasetProblem(("sources", self._file_no, "records", error.row_no), error.code)

    def _add(self, problem: DatasetProblem) -> None:
        self._codes[problem.code] += 1
        if self._codes[problem.code] <= MAX_PROBLEMS_PER_CODE:
            self.problems.append(problem)

    def _keep(self, record: SourceRecord, parts: ItemParts) -> None:
        if self.problems:
            return  # the import is refused already; only its problems are still of use
        if parts.missing_answer:
            self._missing += 1
            if self._missing <= MAX_MISSING_ANSWER_ROWS:
                self._missing_rows.append(parts.row_no)
        self._facts.add(record.names, record.values)
        self._digester.add(parts)
        self.spool.add(parts)

    def check(self, expected: str | None) -> None:
        """Compare the columns with the classification and with the digest of the first file's.

        A file without records has no columns to compare, and one with a record that could not
        be read may have more.
        """
        if self.incomplete or not self.item_count:
            return
        if not set(self._whole.needs.filled) <= set(self.columns):
            # A needed column that is nowhere in the file is one problem, not one per record.
            self.problems = [p for p in self.problems if p.code != "missing_value"]
        self.problems.extend(
            check_columns(self._plan.classification, self.columns, self._whole.needs, self._file_no)
        )
        if expected is not None and columns_digest(self.columns) != expected:
            self.problems.append(DatasetProblem(("sources", self._file_no), "columns_differ"))

    def prepared(self) -> PreparedFile:
        """Return the file, which had no problem."""
        names = self._plan.classification.names()
        return PreparedFile(
            upload=self._upload,
            plan=self._plan,
            item_count=self.item_count,
            content_digests={
                **self._digester.digests(),
                "columns": columns_digest(names),
            },
            missing_answer_count=self._missing,
            missing_answer_rows=tuple(self._missing_rows),
            column_facts=self._facts.result(),
            spool=self.spool,
        )


def _absent(
    readings: Sequence[_FileReading], needs: ColumnNeeds, kept: KeptFiles, columns: set[str] | None
) -> list[DatasetProblem]:
    """Return ``not_a_column`` for each needed column, or field inside one, that is nowhere.

    Kept files with records were checked for the columns already, and a new file with others is
    reported as such.
    """
    if columns is None:
        return []
    known = kept.columns is not None
    absent = [need.path for need in needs.existing if not known and need.name not in columns]
    if (
        needs.nested is not None
        and needs.nested.column in columns
        and not any(reading.incomplete for reading in readings)
    ):
        found = kept.nested_found.union(*(reading.nested_found for reading in readings))
        absent.extend(need.path for need in needs.nested.fields if need.name not in found)
    return [DatasetProblem(path, "not_a_column") for path in absent]


def _read_all(readings: Sequence[_FileReading], plan: ImportPlan) -> list[DatasetProblem]:
    kept = plan.kept
    limits = ReadLimits(RecordBudget(MAX_RECORDS - kept.record_count))
    expected, first = kept.columns, None
    problems: list[DatasetProblem] = []
    for reading in readings:
        reading.read(limits)
        reading.check(expected)
        if first is None and reading.item_count and not reading.incomplete:
            first = set(reading.columns)
            expected = expected or columns_digest(first)
        problems.extend(reading.problems)
        if any(problem.code == "too_many_records" for problem in reading.problems):
            return problems
    count = kept.record_count + sum(reading.item_count for reading in readings)
    if count < MIN_RECORDS and not any(reading.incomplete for reading in readings):
        problems.append(DatasetProblem(("sources",), "too_few_records"))
    return problems + _absent(readings, plan.needs, kept, first)


def prepare_import(
    files: Sequence[UploadedFile], plan: ImportPlan, key: SecretStr
) -> PreparedImport:
    """Read every file, split its records and check everything the content decides.

    Blocking: it takes about half a minute at the limits. The memory in use does not grow
    with the files; the split records take about as much disk as the files.

    Args:
        files: The source files; as many as ``plan.files``, already checked by ``check_plan``.
        plan: The declarations.
        key: The platform's digest key.

    Returns:
        The import, ready to be stored; the caller closes it.

    Raises:
        DatasetImportRefusedError: Something breaks a rule; nothing is kept.
        OSError: A file could not be read or the temporary directory is full; nothing is kept.
    """
    readings: list[_FileReading] = []
    try:
        for file_no, (upload, declared) in enumerate(zip(files, plan.files, strict=True)):
            readings.append(_FileReading(file_no, upload, declared, plan, key))
        problems = _read_all(readings, plan)
        if problems:
            unread = any(reading.incomplete for reading in readings)
            count = None if unread else sum(reading.item_count for reading in readings)
            raise DatasetImportRefusedError(ordered_problems(problems), count)
    except BaseException:
        for reading in readings:
            reading.spool.close()
        raise
    return PreparedImport(
        [reading.prepared() for reading in readings], record_path(plan.record_source)
    )
