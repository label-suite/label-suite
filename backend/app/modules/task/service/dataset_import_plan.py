"""Turning what a request says of source files into an import, and its problems back (#1200).

Creating a task and replacing the files of a draft declare the files, their classification and
their reviews the same way. The dataset module gets columns, places and files, without a word
about the kind of the task (Hard Rule 5).
"""

from collections.abc import Sequence

from app.modules.dataset.service import (
    ColumnNeeds,
    DatasetProblem,
    FileClassification,
    FilePlan,
    FileReview,
    KeptScan,
    NamedColumn,
    NestedFields,
    UploadedFile,
)
from app.modules.task.schemas import (
    TaskCreateDatasetFile,
    TaskCreateDatasetFileFields,
    TaskThreadFields,
)
from app.modules.task.service.task_create_payload import thread_field_map_of
from app.modules.task.task_create_rules import CreateProblem
from app.modules.task.task_dataset_rules import (
    FILLED_ROLES,
    ColumnUse,
    UsedColumns,
    request_path,
)
from app.modules.task.task_settings_rules import StoredSettings

__all__ = ["column_needs", "dataset_problems", "file_plans", "kept_scan", "uploads"]


def _named(uses: Sequence[ColumnUse]) -> tuple[NamedColumn, ...]:
    return tuple(NamedColumn(use.path, use.name) for use in uses)


def column_needs(used: UsedColumns) -> ColumnNeeds:
    """Return what the files must have for the columns a request uses."""
    fields = _named(used.thread_fields)
    return ColumnNeeds(
        existing=_named(used.columns),
        nested=None if used.thread is None else NestedFields(used.thread, fields),
        public=used.public,
        filled=frozenset(use.name for use in used.filled),
    )


def kept_scan(
    stored: StoredSettings,
    used: UsedColumns,
    thread: TaskThreadFields | None,
    *,
    files_go: bool,
    is_whole: bool,
) -> KeptScan:
    """Return what the records imported before have to be asked for a save.

    Args:
        stored: The settings as stored. A column that is an input or evidence there had a value
            everywhere when it became one, so it is not looked at again.
        used: The columns the save uses.
        thread: The thread column and its fields as sent. Unless they differ from the stored
            ones, each is known to occur.
        files_go: A file goes, so whether they still occur is open again.
        is_whole: No new file follows.
    """
    is_open = files_go or thread_field_map_of(thread) != stored.thread_field_map
    before = {name for name, role in stored.field_roles.items() if role in FILLED_ROLES}
    return KeptScan(
        filled=_named([use for use in used.filled if use.name not in before]),
        known_nested=(None if is_open else frozenset(use.name for use in used.thread_fields)),
        is_whole=is_whole,
    )


def uploads(files: Sequence[TaskCreateDatasetFile]) -> list[UploadedFile]:
    """Return the received files as the dataset module takes them."""
    return [UploadedFile(f.filename, f.stream, f.byte_size, f.sha256) for f in files]


def file_plans(declared: Sequence[TaskCreateDatasetFileFields]) -> tuple[FilePlan, ...]:
    """Return the classification and the review of every new file, in source order."""
    return tuple(
        FilePlan(
            FileClassification(
                public=tuple(file.classification.public),
                answer=tuple(file.classification.answer),
                split=tuple(file.classification.split),
                other=tuple(file.classification.other),
            ),
            FileReview(file.review.outcome, file.review.basis),
            file.review.evidence_index,
        )
        for file in declared
    )


def dataset_problems(problems: Sequence[DatasetProblem]) -> list[CreateProblem]:
    """Return the dataset module's problems at their places in the request."""
    return [CreateProblem(request_path(problem.path), problem.code) for problem in problems]
