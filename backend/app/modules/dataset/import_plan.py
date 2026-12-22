"""What an import is asked to do, and the checks that need no file content.

The caller (the task module) turns its request into these types. Names and streams stay out of
every ``repr``: a file name is not to reach a log either.
"""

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
from app.modules.dataset.reading_rules import MAX_FILE_BYTES, MAX_TOTAL_BYTES

__all__ = [
    "SOURCE_EXTENSION",
    "FilePlan",
    "ImportPlan",
    "UploadedFile",
    "check_plan",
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
class ImportPlan:
    """What the creator declared for the whole import.

    Attributes:
        record_source: Where the records are in every file, keys and list positions.
        files: One entry per source file, in source order.
        needs: What the task needs of the columns.
    """

    record_source: tuple[str | int, ...] = field(repr=False)
    files: tuple[FilePlan, ...]
    needs: ColumnNeeds = field(default_factory=ColumnNeeds)


def check_plan(
    files: Sequence[UploadedFile], evidence_count: int, plan: ImportPlan
) -> list[DatasetProblem]:
    """Check everything that can be told without reading a file.

    Args:
        files: The source files; as many as ``plan.files``.
        evidence_count: How many supporting documents were received.
        plan: The declarations.

    Returns:
        The total size, then each file's classification and review, the supporting documents,
        then each file's extension and size.
    """
    problems: list[DatasetProblem] = []
    if sum(file.byte_size for file in files) > MAX_TOTAL_BYTES:
        problems.append(DatasetProblem(("sources",), "total_too_large"))
    for file_no, declared in enumerate(plan.files):
        problems.extend(check_file(declared.classification, declared.review, file_no))
    problems.extend(check_evidence([file.evidence_index for file in plan.files], evidence_count))
    for file_no, file in enumerate(files):
        if PurePath(file.filename).suffix.lower() != SOURCE_EXTENSION:
            problems.append(DatasetProblem(("sources", file_no), "unsupported_format"))
        elif file.byte_size > MAX_FILE_BYTES:
            problems.append(DatasetProblem(("sources", file_no), "too_large"))
    return problems
