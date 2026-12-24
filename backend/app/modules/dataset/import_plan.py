"""What an import is asked to do, and the checks that need no file content.

The caller (the task module) turns its request into these types. Names and streams stay out of
every ``repr``: a file name is not to reach a log either.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import PurePath
from typing import BinaryIO

from app.modules.dataset.classification import (
    ColumnNeeds,
    DatasetProblem,
    FileClassification,
    FileReview,
    check_evidence,
    check_file,
)
from app.modules.dataset.reading_rules import (
    MAX_FILE_BYTES,
    MAX_FILES,
    MAX_RECORDS,
    MAX_TOTAL_BYTES,
    MIN_RECORDS,
)

__all__ = [
    "SOURCE_EXTENSION",
    "FilePlan",
    "ImportPlan",
    "KeptFiles",
    "UploadedFile",
    "check_plan",
    "check_totals",
]

SOURCE_EXTENSION = ".json"


@dataclass(frozen=True)
class UploadedFile:
    """One received file.

    Attributes:
        filename: The original name, already checked by the form.
        stream: The content, seekable; the receiver closes it.
        byte_size: Its measured size.
        sha256: Its plain SHA-256 in hex. For a source file this must not leave the process.
    """

    filename: str = field(repr=False)
    stream: BinaryIO = field(repr=False)
    byte_size: int
    sha256: str = field(repr=False)


@dataclass(frozen=True)
class FilePlan:
    """What the creator declared for one source file.

    Attributes:
        classification: The kind of every column.
        review: The statement about personal data.
        evidence_index: Which supporting document belongs to the review, or ``None``.
    """

    classification: FileClassification
    review: FileReview
    evidence_index: int | None = None


@dataclass(frozen=True)
class KeptFiles:
    """What new files have to fit: the imported files that stay in the dataset.

    It holds no column name of a file and no file name. Without a version, the default, the
    files start a new dataset.

    Attributes:
        dataset_id: The dataset the next version belongs to; a new one without a version.
        version_id: The version the files are kept from, or ``None``.
        ordinals: The source orders of the kept files, ascending.
        source_count: How many source files that version has.
        record_count: How many records the kept files have.
        byte_size: How many bytes they had.
        columns: The digest of their column names; ``None`` when none has a record.
        nested_found: The fields of the needed ``NestedFields`` known to occur in them.
    """

    dataset_id: uuid.UUID = field(default_factory=uuid.uuid4)
    version_id: uuid.UUID | None = None
    ordinals: tuple[int, ...] = ()
    source_count: int = 0
    record_count: int = 0
    byte_size: int = 0
    columns: str | None = field(default=None, repr=False)
    nested_found: frozenset[str] = field(default=frozenset(), repr=False)


@dataclass(frozen=True)
class ImportPlan:
    """What the creator declared for the whole import.

    Attributes:
        record_source: Where the records are in every file, keys and list positions.
        files: One entry per source file, in source order.
        needs: What the task needs of the columns.
        kept: The imported files the new ones follow; none for a new dataset.
    """

    record_source: tuple[str | int, ...] = field(repr=False)
    files: tuple[FilePlan, ...]
    needs: ColumnNeeds = field(default_factory=ColumnNeeds)
    kept: KeptFiles = field(default_factory=KeptFiles)


def check_totals(
    kept: KeptFiles, file_count: int, byte_size: int, record_count: int | None = None
) -> list[DatasetProblem]:
    """Hold the kept and the new files together to the limits of a whole dataset.

    Args:
        kept: The files that stay.
        file_count: How many new files there are.
        byte_size: Their bytes together.
        record_count: Their records together, or ``None`` before anyone counted them.
    """
    problems: list[DatasetProblem] = []
    if len(kept.ordinals) + file_count > MAX_FILES:
        problems.append(DatasetProblem(("dataset",), "too_many_files"))
    if kept.byte_size + byte_size > MAX_TOTAL_BYTES:
        problems.append(DatasetProblem(("sources",), "total_too_large"))
    if record_count is not None:
        total = kept.record_count + record_count
        if total > MAX_RECORDS:
            problems.append(DatasetProblem(("sources",), "too_many_records"))
        elif total < MIN_RECORDS:
            problems.append(DatasetProblem(("sources",), "too_few_records"))
    return problems


def check_plan(
    files: Sequence[UploadedFile], evidence_count: int, plan: ImportPlan
) -> list[DatasetProblem]:
    """Check everything that can be told without reading a file.

    Args:
        files: The source files; as many as ``plan.files``.
        evidence_count: How many supporting documents were received.
        plan: The declarations.

    Returns:
        The limits of the whole dataset, then each file's classification and review, the
        supporting documents, then each file's extension and size.
    """
    problems = check_totals(plan.kept, len(files), sum(file.byte_size for file in files))
    for file_no, declared in enumerate(plan.files):
        problems.extend(check_file(declared.classification, declared.review, file_no))
    problems.extend(check_evidence([file.evidence_index for file in plan.files], evidence_count))
    for file_no, file in enumerate(files):
        if PurePath(file.filename).suffix.lower() != SOURCE_EXTENSION:
            problems.append(DatasetProblem(("sources", file_no), "unsupported_format"))
        elif file.byte_size > MAX_FILE_BYTES:
            problems.append(DatasetProblem(("sources", file_no), "too_large"))
    return problems
