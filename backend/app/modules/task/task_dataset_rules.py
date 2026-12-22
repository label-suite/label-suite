"""The checks of a dataset sent with a create request that belong to the task (spec 03-02).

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
    TaskCreateDatasetFile,
    TaskCreateFields,
)
from app.modules.task.task_create_rules import CreateProblem, Path

__all__ = [
    "ColumnUse",
    "PublicUseCode",
    "UsedColumns",
    "check_dataset_parts",
    "is_dataset_sent",
    "request_path",
    "used_columns",
]

_ROOTS: dict[str | int, Path] = {
    "files": ("payload", "dataset", "files"),
    "sources": (DATASET_FILES,),
    "evidence": (REVIEW_EVIDENCE,),
}
"""Where each part of an import is in the request."""


@dataclass(frozen=True)
class ColumnUse:
    """One place of the request that names a column, or a field inside the thread column."""

    path: Path
    name: str = field(repr=False)


PublicUseCode = Literal["role_not_public", "list_title_not_public", "thread_field_not_public"]
"""The code of a column that must be public, by what the request uses it for."""


@dataclass(frozen=True)
class UsedColumns:
    """The columns a create request uses.

    Attributes:
        columns: Every place that names one; a role's position is that of the key sent.
        public: The columns that must be public, by the code that reports one that is not.
        thread: The thread column, or ``None``.
        thread_fields: The fields inside each turn that are named.
        filled: The columns that must have a value in every record: inputs and evidence.
    """

    columns: tuple[ColumnUse, ...]
    public: Mapping[PublicUseCode, frozenset[str]] = field(repr=False)
    thread: str | None = field(repr=False)
    thread_fields: tuple[ColumnUse, ...]
    filled: frozenset[str] = field(repr=False)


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
        dataset is never taken for a task without one. Otherwise ``invalid_characters`` for
        each step of ``rowSource`` that cannot be stored, then each supporting document of
        another format or over its size.
    """
    if fields.dataset is None or not files or len(fields.dataset.files) != len(files):
        return [CreateProblem(("payload", "dataset"), "incomplete_dataset")]
    problems = [
        CreateProblem(("payload", "rowSource", index), "invalid_characters")
        for index, step in enumerate(fields.row_source)
        if isinstance(step, str) and "\x00" in step
    ]
    for document in evidence:
        extension = PurePath(document.filename).suffix.lower()
        if extension not in GUIDELINE_ATTACHMENT_EXTENSIONS or document.byte_size == 0:
            problems.append(CreateProblem((REVIEW_EVIDENCE, document.index), "unsupported_format"))
        elif document.byte_size > GUIDELINE_ATTACHMENT_MAX_BYTES:
            problems.append(CreateProblem((REVIEW_EVIDENCE, document.index), "too_large"))
    return problems


def request_path(path: Path) -> Path:
    """Return where a problem of the dataset module is in the request."""
    return (*_ROOTS[path[0]], *path[1:]) if path and path[0] in _ROOTS else path


def used_columns(fields: TaskCreateFields) -> UsedColumns:
    """Return every column a create request uses and where it names it.

    A column without a role (``unused``) is not used: the task does not store it, so nothing
    is lost when the files do not have it.
    """
    roles = [
        (index, name, role)
        for index, (name, role) in enumerate(fields.field_roles.items())
        if role != "unused"
    ]
    columns = [ColumnUse(("payload", "fieldRoles", index), name) for index, name, _ in roles]
    public: dict[PublicUseCode, frozenset[str]] = {
        "role_not_public": frozenset(name for _, name, _ in roles)
    }
    if fields.list_title is not None:
        columns.append(ColumnUse(("payload", "listTitle"), fields.list_title))
        public["list_title_not_public"] = frozenset({fields.list_title})
    thread = fields.thread_fields
    inside: list[ColumnUse] = []
    if thread is not None:
        columns.append(ColumnUse(("payload", "threadFields", "column"), thread.column))
        public["thread_field_not_public"] = frozenset({thread.column})
        inside = [
            ColumnUse(("payload", "threadFields", alias), name)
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
        filled=frozenset(name for _, name, role in roles if role in ("input", "evidence")),
    )
