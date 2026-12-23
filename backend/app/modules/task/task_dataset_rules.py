"""The checks of a dataset sent with a request that belong to the task (spec 03-02, 03-03).

The dataset module checks the files, their classification and their reviews without knowing
what a task is. Here is what only the task knows: whether the parts belong together, what a
supporting document may be, and where each column the request uses was named, so that a column
the files do not have is reported at that place. Everything is a path of declared names and
positions plus a code; no column, file name or value is ever part of one (Hard Rule 6).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import PurePath
from typing import Literal

from app.modules.task.creation_options import GUIDELINE_ATTACHMENT_MAX_BYTES
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_EXTENSIONS
from app.modules.task.schemas import (
    DATASET_FILES,
    REVIEW_EVIDENCE,
    FieldRole,
    TaskCreateDatasetFile,
    TaskCreateFields,
    TaskThreadFields,
)
from app.modules.task.task_create_rules import CreateProblem, Path

__all__ = [
    "FILLED_ROLES",
    "ColumnUse",
    "PublicUseCode",
    "UsedColumns",
    "check_dataset_change",
    "check_dataset_parts",
    "is_dataset_sent",
    "request_path",
    "used_columns",
]

_ROOTS: dict[str | int, Path] = {
    "files": ("payload", "dataset", "files"),
    "sources": (DATASET_FILES,),
    "evidence": (REVIEW_EVIDENCE,),
    "dataset": ("payload", "dataset"),
    "kept": ("dataset", "files"),
}
"""Where each part of an import is in the request. A file imported before is not in it: its place
starts at ``dataset`` and counts from 1, like that of a missing answer."""


FILLED_ROLES = frozenset({"input", "evidence"})
"""The roles whose columns need a value in every record."""


@dataclass(frozen=True)
class ColumnUse:
    """One place of the request that names a column, or a field inside the thread column."""

    path: Path
    name: str = field(repr=False)


PublicUseCode = Literal["role_not_public", "list_title_not_public", "thread_field_not_public"]
"""The code of a column that must be public, by what the request uses it for."""


@dataclass(frozen=True)
class UsedColumns:
    """The columns a task uses, by the request that says so.

    Attributes:
        columns: Every place that names one; a role's position is that of the key sent.
        public: The columns that must be public, by the code that reports one that is not.
        thread: The thread column, or ``None``.
        thread_fields: The fields inside each turn that are named.
        filled: The places of the columns that must have a value in every record: inputs and
            evidence.
    """

    columns: tuple[ColumnUse, ...]
    public: Mapping[PublicUseCode, frozenset[str]] = field(repr=False)
    thread: str | None = field(repr=False)
    thread_fields: tuple[ColumnUse, ...]
    filled: tuple[ColumnUse, ...]


def is_dataset_sent(
    fields: TaskCreateFields,
    files: Sequence[TaskCreateDatasetFile],
    evidence: Sequence[TaskCreateDatasetFile],
) -> bool:
    """Return whether any part of a dataset was sent; without one the task has none."""
    return fields.dataset is not None or bool(files) or bool(evidence)


def check_dataset_parts(
    fields: TaskCreateFields,
    files: Sequence[TaskCreateDatasetFile],
    evidence: Sequence[TaskCreateDatasetFile],
) -> list[CreateProblem]:
    """Check a request that has some part of a dataset, without reading a file.

    Args:
        fields: The validated ``payload``.
        files: The source files.
        evidence: The supporting documents.

    Returns:
        ``incomplete_dataset`` alone when the parts do not belong together, so half a
        dataset is never taken for a task without one. Otherwise each supporting document of
        another format or over its size.
    """
    if fields.dataset is None or not files or len(fields.dataset.files) != len(files):
        return [CreateProblem(("payload", "dataset"), "incomplete_dataset")]
    problems: list[CreateProblem] = []
    for document in evidence:
        extension = PurePath(document.filename).suffix.lower()
        if extension not in GUIDELINE_ATTACHMENT_EXTENSIONS or document.byte_size == 0:
            problems.append(CreateProblem((REVIEW_EVIDENCE, document.index), "unsupported_format"))
        elif document.byte_size > GUIDELINE_ATTACHMENT_MAX_BYTES:
            problems.append(CreateProblem((REVIEW_EVIDENCE, document.index), "too_large"))
    return problems


def check_dataset_change(
    sent: Sequence[int],
    found: Sequence[int],
    source_count: int,
    new_file_count: int,
    *,
    same_row_source: bool,
    path: Path = (),
) -> list[CreateProblem]:
    """Check which imported files a save keeps, before anything is known of the new ones.

    Args:
        sent: The source orders to keep, as sent.
        found: Those of them the task's version has, ascending and each once.
        source_count: How many source files that version has; 0 without a dataset.
        new_file_count: How many new files there are.
        same_row_source: The records are where they were when the kept files were imported.
        path: Where the section is in the request.

    Returns:
        ``dataset_required`` or ``dataset_unchanged``, then ``unknown_source``, then
        ``row_source_fixed``.
    """
    problems: list[CreateProblem] = []
    if not sent and not new_file_count:
        problems.append(CreateProblem((*path, "dataset"), "dataset_required"))
    elif not new_file_count and len(found) == source_count and list(sent) == list(found):
        problems.append(CreateProblem((*path, "dataset"), "dataset_unchanged"))
    if list(sent) != list(found):
        problems.append(CreateProblem((*path, "dataset", "keptSources"), "unknown_source"))
    if sent and not same_row_source:
        problems.append(CreateProblem((*path, "rowSource"), "row_source_fixed"))
    return problems


def request_path(path: Path) -> Path:
    """Return where a problem of the dataset module is in the request."""
    return (*_ROOTS[path[0]], *path[1:]) if path and path[0] in _ROOTS else path


def used_columns(
    field_roles: Mapping[str, FieldRole],
    list_title: str | None,
    thread: TaskThreadFields | None,
    prefix: Path = (),
) -> UsedColumns:
    """Return every column a request uses and where it names it.

    A column without a role (``unused``) is not used: the task does not store it, so nothing
    is lost when the files do not have it.

    Args:
        field_roles: Each column and its role as sent.
        list_title: The list-title column, or ``None`` for automatic.
        thread: The thread column and its fields, or ``None``.
        prefix: Where the three are in the request.
    """
    uses = [
        (ColumnUse((*prefix, "fieldRoles", index), name), role)
        for index, (name, role) in enumerate(field_roles.items())
        if role != "unused"
    ]
    columns = [use for use, _ in uses]
    public: dict[PublicUseCode, frozenset[str]] = {
        "role_not_public": frozenset(use.name for use in columns)
    }
    if list_title is not None:
        columns.append(ColumnUse((*prefix, "listTitle"), list_title))
        public["list_title_not_public"] = frozenset({list_title})
    inside: list[ColumnUse] = []
    if thread is not None:
        columns.append(ColumnUse((*prefix, "threadFields", "column"), thread.column))
        public["thread_field_not_public"] = frozenset({thread.column})
        inside = [
            ColumnUse((*prefix, "threadFields", alias), name)
            for alias, name in (
                ("text", thread.text),
                ("speaker", thread.speaker),
                ("turnId", thread.turn_id),
                ("replyTo", thread.reply_to),
            )
            if name is not None
        ]
    return UsedColumns(
        columns=tuple(columns),
        public=public,
        thread=None if thread is None else thread.column,
        thread_fields=tuple(inside),
        filled=tuple(use for use, role in uses if role in FILLED_ROLES),
    )
