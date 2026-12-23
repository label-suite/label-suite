"""The checks a new task passes before it is written (spec 03-02 §建立任務; #761 handover).

``check_task_create`` repeats, on the platform, what the New Task page checks before it
sends: the first step's choice against the creation options, the column roles, the list
title and thread columns, the declared record count and the sample, the two guideline
texts, the whole step-two configuration through ``validate_task_config`` (its paths under
``("payload", "config")``), and the attachments' count, extension and size. Content that
only the storage can read (a file header) is checked when the attachment is staged.

The name, the first step's choice and the column checks are also public on their own
(``check_task_name``, ``check_first_step``, ``check_columns``): the task settings run the
same rules on a stored task, with their problems under another path prefix and the
columns limited to those of its dataset.

Every problem is a path from the form part and a rule code, never a submitted value or a
file name. Problems come in the contract's field order (api-contract §TaskCreateFields),
then the attachments by group and index. The rules depend on the configuration only,
never on a category's or output type's name (Hard Rule 5).
"""

from collections import Counter
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from pathlib import PurePath
from typing import Literal

from app.modules.task.creation_options import (
    DATASET_MIN_RECORDS,
    GUIDELINE_ATTACHMENT_MAX_BYTES,
    GUIDELINE_ATTACHMENTS_MAX_COUNT,
    GUIDELINE_TEXT_MAX_LENGTH,
    TASK_NAME_MAX_LENGTH,
    CategoryEntry,
    TaskCreationOptions,
)
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_EXTENSIONS
from app.modules.task.output_settings import OutputSettingsCatalog
from app.modules.task.output_settings_rules import ProblemCode
from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    FieldRole,
    TaskCreateAttachment,
    TaskCreateFields,
    TaskThreadFields,
)
from app.modules.task.task_config_rules import (
    ConfigProblemCode,
    TaskConfigCatalog,
    TaskSelection,
    validate_task_config,
)

__all__ = [
    "ClosureProblemCode",
    "COLUMN_NAME_MAX_LENGTH",
    "CreateProblem",
    "CreateProblemCode",
    "DatasetCreateProblemCode",
    "PublicationProblemCode",
    "SectionProblemCode",
    "TaskCreateRules",
    "check_columns",
    "check_first_step",
    "check_list_title",
    "check_task_create",
    "check_task_name",
]

CreateProblemCode = Literal[
    "blank",
    "too_long",
    "unknown_option",
    "duplicate",
    "output_outside_category",
    "single_selection_exceeded",
    "input_count_mismatch",
    "not_a_column",
    "list_title_column",
    "role_not_allowed",
    "too_few_records",
    "out_of_range",
    "too_many_attachments",
    "unsupported_format",
    "too_large",
    "invalid_characters",
]
"""The rule codes of a create request and of the task settings; ``config`` problems keep
their own codes."""

SectionProblemCode = Literal[
    "unknown_attachment",
    "below_minimum",
    "required",
    "not_assignable",
    "no_plain_reviewer",
    "invalid_email",
    "threshold_not_allowed",
    "threshold_out_of_range",
]
"""The rule codes only the settings sections and the member requests report."""

DatasetCreateProblemCode = Literal[
    "incomplete_dataset",
    "evidence_mismatch",
    "review_contradicts_classification",
    "several_split_columns",
    "unclassified_column",
    "role_not_public",
    "list_title_not_public",
    "thread_field_not_public",
    "total_too_large",
    "too_many_records",
    "not_utf8",
    "invalid_json",
    "record_source_missing",
    "columns_differ",
    "too_many_columns",
    "column_name_too_long",
    "duplicate_field",
    "record_too_large",
    "too_deep",
    "unsupported_number",
    "unknown_split",
    "missing_value",
    "dataset_required",
    "dataset_unchanged",
    "unknown_source",
    "row_source_fixed",
    "too_many_files",
]
"""The rule codes only a dataset reports, sent with a create request or changed later; the last
five are of a change (#1200)."""

PublicationProblemCode = Literal[
    "note_required",
    "note_not_allowed",
    "annotators_short",
    "reviewers_short",
    "non_arbiter_reviewers_short",
    "official_pool_short",
    "dataset_missing",
    "dataset_not_ready",
    "missing_answer_total",
    "missing_answer",
    "iaa_not_computed",
]
"""The rule codes only publishing reports: the revision notes, the conditions, whose path is
empty, and where a test set lacks answers."""

ClosureProblemCode = Literal[
    "reason_not_allowed",
    "work_not_submitted",
    "reviews_not_final",
    "disputes_open",
    "exceptions_open",
    "quality_not_ready",
]
"""The rule codes only closing a task's cycle reports: the reason, then the conditions, whose
path is empty."""

COLUMN_NAME_MAX_LENGTH = 1_000
"""The most code points of a column name in ``fieldRoles``."""

LIST_TITLE_WITHOUT_ROLE = "id"
"""The one column that may be the list title without a role (spec 03-02 §清單標題)."""

Path = tuple[str | int, ...]


@dataclass(frozen=True)
class CreateProblem:
    """One reason a create request is refused.

    Attributes:
        path: From the form part, e.g. ``("payload", "samplingValue")``,
            ``("payload", "config", "outputs", 0, "config")`` or
            ``("annotatorAttachments", 1)``.
        code: A ``CreateProblemCode``, ``DatasetCreateProblemCode``, ``SectionProblemCode``,
            ``PublicationProblemCode`` or ``ClosureProblemCode``, or the configuration check's
            own code under
            ``("payload", "config")``.
    """

    path: Path
    code: (
        CreateProblemCode
        | DatasetCreateProblemCode
        | SectionProblemCode
        | PublicationProblemCode
        | ClosureProblemCode
        | ConfigProblemCode
        | ProblemCode
    )


@dataclass(frozen=True)
class TaskCreateRules:
    """What a create request is checked against; immutable.

    Attributes:
        options: The categories and input types.
        config: The declarations the whole configuration is checked against.
    """

    options: TaskCreationOptions
    config: TaskConfigCatalog

    @classmethod
    def from_configuration(
        cls,
        options: TaskCreationOptions,
        settings: OutputSettingsCatalog,
        catalog: OutputTypeCatalog,
    ) -> "TaskCreateRules":
        """Build the rules from the loaded configuration, which was checked when loaded."""
        return cls(options, TaskConfigCatalog.from_configuration(options, settings, catalog))


def _payload(*path: str | int) -> Path:
    return ("payload", *path)


def _choices(field: str, values: Sequence[str], known: set[str], path: Path) -> list[CreateProblem]:
    """Return ``blank``, then each unknown value, then each repeat, by index."""
    if not values:
        return [CreateProblem((*path, field), "blank")]
    unknown = [
        CreateProblem((*path, field, i), "unknown_option")
        for i, value in enumerate(values)
        if value not in known
    ]
    seen: set[str] = set()
    repeated: list[CreateProblem] = []
    for i, value in enumerate(values):
        if value in seen:
            repeated.append(CreateProblem((*path, field, i), "duplicate"))
        seen.add(value)
    return unknown + repeated


def check_task_name(name: str, path: Path) -> list[CreateProblem]:
    """Check a task name: not blank once trimmed and at most ``TASK_NAME_MAX_LENGTH``.

    Args:
        name: The name as typed.
        path: The prefix of the problem path, e.g. ``("payload",)`` or ``()``.

    Returns:
        ``blank`` or ``too_long`` at ``(*path, "name")``, or nothing.
    """
    if not name.strip():
        return [CreateProblem((*path, "name"), "blank")]
    if len(name) > TASK_NAME_MAX_LENGTH:
        return [CreateProblem((*path, "name"), "too_long")]
    return []


def check_first_step(
    categories: Sequence[str],
    input_type: str,
    output_types: Sequence[str],
    rules: TaskCreateRules,
    path: Path,
) -> list[CreateProblem]:
    """Check the first step's choice against the creation options.

    Args:
        categories: The chosen category keys.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in order.
        rules: The creation options to check against.
        path: The prefix of every problem path.

    Returns:
        Each blank, unknown or repeated category, an unknown input type, each blank,
        unknown or repeated output type, each output type outside the chosen categories,
        then ``single_selection_exceeded`` once; empty when the choice is valid.
    """
    known: Mapping[str, CategoryEntry] = {c.key: c for c in rules.options.categories()}
    home = {key: c for c in known.values() for key in c.output_types}
    problems = _choices("categories", categories, set(known), path)
    if input_type not in {i.key for i in rules.options.input_types()}:
        problems.append(CreateProblem((*path, "inputType"), "unknown_option"))
    problems.extend(_choices("outputTypes", output_types, set(home), path))
    chosen = set(categories)
    problems.extend(
        CreateProblem((*path, "outputTypes", i), "output_outside_category")
        for i, key in enumerate(output_types)
        if key in home and home[key].key not in chosen
    )
    per_category = Counter(home[key].key for key in set(output_types) if key in home)
    if any(known[key].selection == "single" and count > 1 for key, count in per_category.items()):
        problems.append(CreateProblem((*path, "outputTypes"), "single_selection_exceeded"))
    return problems


def _config(fields: TaskCreateFields, rules: TaskCreateRules) -> list[CreateProblem]:
    selection = TaskSelection(fields.input_type, tuple(fields.output_types))
    return [
        CreateProblem(_payload("config", *problem.path), problem.code)
        for problem in validate_task_config(fields.config, selection, rules.config)
    ]


def check_list_title(
    roles: Mapping[str, FieldRole],
    title: str | None,
    path: Path,
    columns: Collection[str] | None,
) -> list[CreateProblem]:
    """Check the list title the same way for a new task and for a save of its basic info.

    Args:
        roles: Each column and its role as sent; one that is not named has none.
        title: The list-title column, or ``None`` for automatic.
        path: The prefix of the problem path.
        columns: The columns that exist, or ``None`` when that is not known here.

    Returns:
        ``not_a_column`` for one outside ``columns``. Then nothing for an input or evidence
        column, or for one called ``id`` without a role; ``role_not_allowed`` for an output
        and ``list_title_column`` for another without a role.
    """
    place = (*path, "listTitle")
    if title is not None and columns is not None and title not in columns:
        return [CreateProblem(place, "not_a_column")]
    role = "unused" if title is None else roles.get(title, "unused")
    if title is None or role in ("input", "evidence"):
        return []
    if role == "output":
        return [CreateProblem(place, "role_not_allowed")]
    return [] if title == LIST_TITLE_WITHOUT_ROLE else [CreateProblem(place, "list_title_column")]


def check_columns(
    field_roles: Mapping[str, FieldRole],
    input_type: str,
    list_title: str | None,
    thread: TaskThreadFields | None,
    rules: TaskCreateRules,
    path: Path,
    *,
    is_new: bool = True,
    columns: Collection[str] | None = None,
) -> list[CreateProblem]:
    """Check the column roles, the list title and the thread column.

    For a new task the list title and the thread column must be named in ``field_roles``. For
    a stored one the thread column needs a role other than ``unused``, and every column that is
    used must be in ``columns`` when they are given. No problem names a column. The thread's
    other four fields are inside each turn, not columns, so they are not checked here.

    Args:
        field_roles: Each column and its role.
        input_type: The chosen input type key; its ``inputFieldCount`` is enforced.
        list_title: The list-title column, or ``None`` for automatic.
        thread: The thread column and its sub-fields, or ``None``.
        rules: The creation options to check against.
        path: The prefix of every problem path.
        is_new: Whether the task is being created.
        columns: The columns a stored task may use, or ``None`` when that is not known here. A
            protected one is not among them, so it is refused like one that does not exist.

    Returns:
        Blank or too long column names, the position of each column outside ``columns``, the
        input count, the list title, then the thread column; empty when all hold.
    """
    roles = field_roles
    problems: list[CreateProblem] = []
    if any(not name.strip() for name in roles):
        problems.append(CreateProblem((*path, "fieldRoles"), "blank"))
    if any(len(name) > COLUMN_NAME_MAX_LENGTH for name in roles):
        problems.append(CreateProblem((*path, "fieldRoles"), "too_long"))
    problems.extend(
        CreateProblem((*path, "fieldRoles", index), "not_a_column")
        for index, (name, role) in enumerate(roles.items())
        if columns is not None and role != "unused" and name not in columns
    )
    counts = {i.key: i.input_field_count for i in rules.options.input_types()}
    expected = counts.get(input_type)
    inputs = sum(1 for role in roles.values() if role == "input")
    if expected is not None and inputs != expected:
        problems.append(CreateProblem((*path, "fieldRoles"), "input_count_mismatch"))
    problems.extend(check_list_title(roles, list_title, path, roles.keys() if is_new else columns))
    if thread is not None:
        used = {name for name, role in roles.items() if is_new or role != "unused"}
        if thread.column not in (used if columns is None else used.intersection(columns)):
            problems.append(CreateProblem((*path, "threadFields", "column"), "not_a_column"))
    return problems


def _settings(fields: TaskCreateFields, has_dataset: bool) -> list[CreateProblem]:
    problems: list[CreateProblem] = []
    count = fields.dataset_record_count
    if count < DATASET_MIN_RECORDS and not has_dataset:
        problems.append(CreateProblem(_payload("datasetRecordCount"), "too_few_records"))
    if fields.sampling_value < 1 or (fields.sampling_value >= count and not has_dataset):
        problems.append(CreateProblem(_payload("samplingValue"), "out_of_range"))
    for alias, text in (
        ("annotatorGuidelineText", fields.annotator_guideline_text),
        ("reviewerGuidelineText", fields.reviewer_guideline_text),
    ):
        if len(text) > GUIDELINE_TEXT_MAX_LENGTH:
            problems.append(CreateProblem(_payload(alias), "too_long"))
    return problems


def _attachments(attachments: Sequence[TaskCreateAttachment]) -> list[CreateProblem]:
    problems: list[CreateProblem] = []
    for group in ATTACHMENT_GROUPS:
        files = [a for a in attachments if a.group == group]
        if len(files) > GUIDELINE_ATTACHMENTS_MAX_COUNT:
            problems.append(CreateProblem((group,), "too_many_attachments"))
        for file in files:
            extension = PurePath(file.filename).suffix.lower()
            if extension not in GUIDELINE_ATTACHMENT_EXTENSIONS or file.byte_size == 0:
                problems.append(CreateProblem((group, file.index), "unsupported_format"))
            elif file.byte_size > GUIDELINE_ATTACHMENT_MAX_BYTES:
                problems.append(CreateProblem((group, file.index), "too_large"))
    return problems


def check_task_create(
    fields: TaskCreateFields,
    attachments: Sequence[TaskCreateAttachment],
    rules: TaskCreateRules,
    *,
    has_dataset: bool = False,
) -> list[CreateProblem]:
    """Check a create request against the configuration; a pure function.

    It reads neither the attachments' bytes nor any database, changes nothing and raises
    nothing.

    Args:
        fields: The validated ``payload``.
        attachments: The attachments of both groups.
        rules: The creation options and declarations to check against.
        has_dataset: Source files were sent, so the declared record count says nothing: the
            sample is compared with the platform's own count once the files are read.

    Returns:
        Every problem: the name, the first step's choice, the whole configuration, the
        column roles, the list title and thread columns, the record count, the sample,
        the two guideline texts, then each attachment group's count and each attachment
        by index. Empty when the request may be written.
    """
    prefix = _payload()
    problems = check_task_name(fields.name, prefix)
    problems.extend(
        check_first_step(fields.categories, fields.input_type, fields.output_types, rules, prefix)
    )
    problems.extend(_config(fields, rules))
    problems.extend(
        check_columns(
            fields.field_roles,
            fields.input_type,
            fields.list_title,
            fields.thread_fields,
            rules,
            prefix,
        )
    )
    problems.extend(_settings(fields, has_dataset))
    problems.extend(_attachments(attachments))
    return problems
