"""The declared classification of a file's columns, its review, and what they do to a record.

The creator puts every first-level column of a file into exactly one of four kinds and states
the outcome of the personal data review (spec 05-03 §匯入前要把欄位分成可公開與受保護). Nothing
here guesses from a column name. The module knows no task and no output type (Hard Rule 5):
what a task needs of its columns arrives as ``ColumnNeeds``.

A problem is a path of fixed words and positions plus a code. It never holds a column name or
a value, because the name alone may say that there is an answer (Hard Rule 6).
"""

from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal

from app.modules.dataset.reading_rules import (
    JS_WHITESPACE,
    SPLIT_SPELLINGS,
    is_answer,
    is_missing,
)
from app.modules.dataset.record_reader import FileErrorCode, RecordProblemCode, SourceRecord
from app.modules.dataset.value_sets import DeclaredSplit, ReviewOutcome

__all__ = [
    "REVIEW_BASIS_MAX_LENGTH",
    "ColumnNeeds",
    "DatasetProblem",
    "DatasetProblemCode",
    "FileClassification",
    "FileReview",
    "ItemParts",
    "NamedColumn",
    "NestedFields",
    "PublicNeedCode",
    "RecordSplitter",
    "check_columns",
    "check_evidence",
    "check_file",
    "check_review",
]

REVIEW_BASIS_MAX_LENGTH = 500
"""The most code points of the review's reasons, without the white space around them."""

type PublicNeedCode = Literal["role_not_public", "list_title_not_public", "thread_field_not_public"]
type DatasetProblemCode = (
    FileErrorCode
    | RecordProblemCode
    | PublicNeedCode
    | Literal[
        "unclassified_column",
        "not_a_column",
        "duplicate",
        "several_split_columns",
        "blank",
        "too_long",
        "invalid_characters",
        "review_contradicts_classification",
        "evidence_mismatch",
        "unsupported_format",
        "too_large",
        "columns_differ",
        "total_too_large",
        "too_few_records",
        "too_many_files",
        "unknown_split",
        "missing_value",
    ]
)


@dataclass(frozen=True)
class DatasetProblem:
    """One reason an import is refused.

    Attributes:
        path: Where: ``("files", n, …)`` in the declarations, ``("sources", n, …)`` in the
            source files with the row after ``"records"``, ``("evidence", i)`` in the
            supporting documents, ``("dataset",)`` for the files as a whole. File, list and
            document numbers start at 0, rows at 1. ``("kept", s, "records", r)`` is in a file
            imported before, by its source order ``s`` from 1.
        code: Why.
    """

    path: tuple[str | int, ...]
    code: DatasetProblemCode


@dataclass(frozen=True)
class FileClassification:
    """The four kinds of one file's columns; the names stay out of its ``repr``.

    Attributes:
        public: Columns anyone in the task may see.
        answer: Ground-truth answers.
        split: The column that declares the split; at most one.
        other: Personal or other protected data.
    """

    public: tuple[str, ...] = field(default=(), repr=False)
    answer: tuple[str, ...] = field(default=(), repr=False)
    split: tuple[str, ...] = field(default=(), repr=False)
    other: tuple[str, ...] = field(default=(), repr=False)

    def kinds(self) -> tuple[tuple[str, tuple[str, ...]], ...]:
        """Return each kind with its columns, in the order problems are reported."""
        return (
            ("public", self.public),
            ("answer", self.answer),
            ("split", self.split),
            ("other", self.other),
        )

    def names(self) -> tuple[str, ...]:
        """Return every declared column, repeats included."""
        return (*self.public, *self.answer, *self.split, *self.other)


@dataclass(frozen=True)
class FileReview:
    """The creator's statement about personal data in one file; its content is not printed."""

    outcome: ReviewOutcome = field(repr=False)
    basis: str = field(repr=False)


@dataclass(frozen=True)
class NamedColumn:
    """One place that names a column which must exist.

    Attributes:
        path: Where; the caller's own path, reported back as it is.
        name: The column, or a field inside a column.
    """

    path: tuple[str | int, ...]
    name: str = field(repr=False)


@dataclass(frozen=True)
class NestedFields:
    """Fields that some object in the lists of one column must have.

    Attributes:
        column: The column that holds a list of objects.
        fields: The fields; each must occur at least once in the whole import.
    """

    column: str = field(repr=False)
    fields: tuple[NamedColumn, ...]


@dataclass(frozen=True)
class ColumnNeeds:
    """What the task needs of the columns, whatever kind of task it is.

    Attributes:
        existing: The columns that must be in the files that have records.
        nested: The fields that must occur inside one column, or ``None``.
        public: For each code, the columns that must be public in every file with records.
        filled: The columns that must have a value in every record.
    """

    existing: tuple[NamedColumn, ...] = ()
    nested: NestedFields | None = None
    public: Mapping[PublicNeedCode, Collection[str]] = field(default_factory=dict, repr=False)
    filled: Collection[str] = field(default=frozenset(), repr=False)


class ItemParts:
    """One record split into what is stored; each part is JSON text cut from the file.

    Its ``repr`` shows the row number only.

    Attributes:
        row_no: The record's position in its file, from 1.
        public: The object of the public columns the record has.
        split: The declared split, ``None`` when the source does not declare one.
        answer: The object of the answer columns; ``None`` when none has an
            answer (``is_answer``).
        other: The object of the other protected columns; ``None`` when it has none.
        missing_answer: The record is in the test set and has no answer.
    """

    __slots__ = ("answer", "missing_answer", "other", "public", "row_no", "split")

    def __init__(
        self,
        row_no: int,
        public: str,
        split: DeclaredSplit | None,
        answer: str | None,
        other: str | None,
        missing_answer: bool,
    ) -> None:
        self.row_no = row_no
        self.public = public
        self.split = split
        self.answer = answer
        self.other = other
        self.missing_answer = missing_answer

    def __repr__(self) -> str:
        """Return the row number only: the rest is file content."""
        return f"ItemParts(row_no={self.row_no})"


def check_file(
    classification: FileClassification, review: FileReview, file_no: int
) -> list[DatasetProblem]:
    """Check one file's declarations against themselves, before the file is read.

    Args:
        classification: The four kinds as declared.
        review: The review as declared.
        file_no: The file's position, from 0.

    Returns:
        Each repeated column, ``several_split_columns``, then the review's problems.
    """
    place = ("files", file_no, "classification")
    problems: list[DatasetProblem] = []
    seen: set[str] = set()
    for kind, names in classification.kinds():
        for index, name in enumerate(names):
            if name in seen:
                problems.append(DatasetProblem((*place, kind, index), "duplicate"))
            seen.add(name)
    if len(classification.split) > 1:
        problems.append(DatasetProblem((*place, "split"), "several_split_columns"))
    return problems + check_review(review, classification, file_no)


def check_review(
    review: FileReview, classification: FileClassification, file_no: int
) -> list[DatasetProblem]:
    """Check that a review is complete and does not contradict the classification.

    Args:
        review: The review as declared or stored.
        classification: The kinds of the same file's columns.
        file_no: The file's position, from 0.

    Returns:
        One problem of the reasons, then ``review_contradicts_classification``.
    """
    place = ("files", file_no, "review")
    has_protected = classification.answer or classification.split or classification.other
    problems: list[DatasetProblem] = []
    basis = review.basis.strip(JS_WHITESPACE)
    if not basis:
        problems.append(DatasetProblem((*place, "basis"), "blank"))
    elif len(basis) > REVIEW_BASIS_MAX_LENGTH:
        problems.append(DatasetProblem((*place, "basis"), "too_long"))
    elif "\x00" in review.basis:
        problems.append(DatasetProblem((*place, "basis"), "invalid_characters"))
    if review.outcome == "sensitive_fields_protected" and not has_protected:
        problems.append(DatasetProblem((*place, "outcome"), "review_contradicts_classification"))
    return problems


def check_evidence(indexes: Sequence[int | None], count: int) -> list[DatasetProblem]:
    """Check that every supporting document belongs to exactly one file's review.

    Args:
        indexes: For each file, the document its review names, or ``None``.
        count: How many documents were sent.

    Returns:
        ``evidence_mismatch`` for each review that names a document that is not there or is
        taken, then for each document nobody named.
    """
    named: set[int] = set()
    problems: list[DatasetProblem] = []
    for file_no, index in enumerate(indexes):
        if index is None:
            continue
        if not 0 <= index < count or index in named:
            path = ("files", file_no, "review", "evidenceIndex")
            problems.append(DatasetProblem(path, "evidence_mismatch"))
        named.add(index)
    problems.extend(
        DatasetProblem(("evidence", index), "evidence_mismatch")
        for index in range(count)
        if index not in named
    )
    return problems


def check_columns(
    classification: FileClassification, columns: Collection[str], needs: ColumnNeeds, file_no: int
) -> list[DatasetProblem]:
    """Check one file's classification against the columns it really has.

    Not for a file without records: it has no columns to compare.

    Args:
        classification: The four kinds as declared.
        columns: Every first-level column of the file.
        needs: What the task needs of its columns.
        file_no: The file's position, from 0.

    Returns:
        One ``unclassified_column`` however many there are, ``not_a_column`` for each
        declared column the file lacks, then each needed column that is protected.
    """
    place = ("files", file_no, "classification")
    declared = set(classification.names())
    existing = set(columns)
    problems: list[DatasetProblem] = []
    if existing - declared:
        problems.append(DatasetProblem(place, "unclassified_column"))
    for kind, names in classification.kinds():
        for index, name in enumerate(names):
            if name not in existing:
                problems.append(DatasetProblem((*place, kind, index), "not_a_column"))
            elif kind != "public":
                problems.extend(
                    DatasetProblem((*place, kind, index), code)
                    for code, needed in needs.public.items()
                    if name in needed
                )
    return problems


@dataclass(frozen=True)
class _Places:
    """Which positions of a record go where, for one sequence of column names."""

    public: tuple[int, ...]
    answer: tuple[int, ...]
    split: int | None
    other: tuple[int, ...]
    filled: tuple[int, ...]
    lacks_filled: bool


def _object(members: list[str], positions: tuple[int, ...]) -> str:
    return "{" + ",".join([members[position] for position in positions]) + "}"


class RecordSplitter:
    """Splits the records of one file by its classification.

    Args:
        classification: The declared kinds; a column in none of them is stored nowhere, and
            ``check_columns`` reports it.
        needs: The columns that must have a value.
        file_no: The file's position, from 0, for the problems.
    """

    def __init__(
        self, classification: FileClassification, needs: ColumnNeeds, file_no: int
    ) -> None:
        self._classification = classification
        self._filled = frozenset(needs.filled)
        self._file_no = file_no
        self._names: list[str] | None = None
        self._places = _Places((), (), None, (), (), False)

    def split(self, record: SourceRecord) -> ItemParts | DatasetProblem:
        """Return the record's parts, or its first problem.

        Args:
            record: A record of the file.

        Returns:
            The parts, or ``unknown_split`` or ``missing_value`` at the record's row.
        """
        if record.names is not self._names:
            self._places = self._locate(record.names)
            self._names = record.names
        places, values = self._places, record.values
        split: DeclaredSplit | None = None
        if places.split is not None and not is_missing(values[places.split]):
            written = values[places.split]
            if not isinstance(written, str) or written not in SPLIT_SPELLINGS:
                return self._problem(record, "unknown_split")
            split = SPLIT_SPELLINGS[written]
        if places.lacks_filled or any(is_missing(values[index]) for index in places.filled):
            return self._problem(record, "missing_value")
        answered = any(is_answer(values[index]) for index in places.answer)
        return ItemParts(
            record.row_no,
            _object(record.members, places.public),
            split,
            _object(record.members, places.answer) if answered else None,
            _object(record.members, places.other) if places.other else None,
            split == "test" and not answered,
        )

    def _problem(
        self, record: SourceRecord, code: Literal["unknown_split", "missing_value"]
    ) -> DatasetProblem:
        return DatasetProblem(("sources", self._file_no, "records", record.row_no), code)

    def _locate(self, names: list[str]) -> _Places:
        kinds = {name: kind for kind, members in self._classification.kinds() for name in members}

        def of(kind: str) -> tuple[int, ...]:
            return tuple(index for index, name in enumerate(names) if kinds.get(name) == kind)

        split = of("split")
        return _Places(
            public=of("public"),
            answer=of("answer"),
            split=split[0] if split else None,
            other=of("other"),
            filled=tuple(index for index, name in enumerate(names) if name in self._filled),
            lacks_filled=not self._filled.issubset(names),
        )
