"""The checks a new task passes before it is written (spec 03-02 §建立任務; #761 handover).

``check_task_create`` repeats, on the platform, what the New Task page checks before it
sends: the first step's choice against the creation options, the column roles, the list
title and thread columns, the declared record count and the sample, the two guideline
texts, the whole step-two configuration through ``validate_task_config`` (its paths under
``("payload", "config")``), and the attachments' count, extension and size. Content that
only the storage can read (a file header) is checked when the attachment is staged.

Every problem is a path from the form part and a rule code, never a submitted value or a
file name. Problems come in the contract's field order (api-contract §TaskCreateFields),
then the attachments by group and index. The rules depend on the configuration only,
never on a category's or output type's name (Hard Rule 5).
"""

from collections import Counter
from collections.abc import Mapping, Sequence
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
    TaskCreateAttachment,
    TaskCreateFields,
)
from app.modules.task.task_config_rules import (
    ConfigProblemCode,
    TaskConfigCatalog,
    TaskSelection,
    validate_task_config,
)

__all__ = [
    "COLUMN_NAME_MAX_LENGTH",
    "CreateProblem",
    "CreateProblemCode",
    "TaskCreateRules",
    "check_task_create",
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
    "role_not_allowed",
    "too_few_records",
    "out_of_range",
    "too_many_attachments",
    "unsupported_format",
    "too_large",
]
"""The rule codes of a create request; ``config`` problems keep their own codes."""

COLUMN_NAME_MAX_LENGTH = 1_000
"""The most code points of a column name in ``fieldRoles``."""

Path = tuple[str | int, ...]


@dataclass(frozen=True)
class CreateProblem:
    """One reason a create request is refused.

    Attributes:
        path: From the form part, e.g. ``("payload", "samplingValue")``,
            ``("payload", "config", "outputs", 0, "config")`` or
            ``("annotatorAttachments", 1)``.
        code: A ``CreateProblemCode``, or the configuration check's own code under
            ``("payload", "config")``.
    """

    path: Path
    code: CreateProblemCode | ConfigProblemCode | ProblemCode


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


def _choices(field: str, values: Sequence[str], known: set[str]) -> list[CreateProblem]:
    """Return ``blank``, then each unknown value, then each repeat, by index."""
    if not values:
        return [CreateProblem(_payload(field), "blank")]
    unknown = [
        CreateProblem(_payload(field, i), "unknown_option")
        for i, value in enumerate(values)
        if value not in known
    ]
    seen: set[str] = set()
    repeated: list[CreateProblem] = []
    for i, value in enumerate(values):
        if value in seen:
            repeated.append(CreateProblem(_payload(field, i), "duplicate"))
        seen.add(value)
    return unknown + repeated


def _first_step(fields: TaskCreateFields, rules: TaskCreateRules) -> list[CreateProblem]:
    categories: Mapping[str, CategoryEntry] = {c.key: c for c in rules.options.categories()}
    home = {key: c for c in categories.values() for key in c.output_types}
    problems = _choices("categories", fields.categories, set(categories))
    if fields.input_type not in {i.key for i in rules.options.input_types()}:
        problems.append(CreateProblem(_payload("inputType"), "unknown_option"))
    problems.extend(_choices("outputTypes", fields.output_types, set(home)))
    chosen = set(fields.categories)
    problems.extend(
        CreateProblem(_payload("outputTypes", i), "output_outside_category")
        for i, key in enumerate(fields.output_types)
        if key in home and home[key].key not in chosen
    )
    per_category = Counter(home[key].key for key in set(fields.output_types) if key in home)
    if any(
        categories[key].selection == "single" and count > 1 for key, count in per_category.items()
    ):
        problems.append(CreateProblem(_payload("outputTypes"), "single_selection_exceeded"))
    return problems


def _config(fields: TaskCreateFields, rules: TaskCreateRules) -> list[CreateProblem]:
    selection = TaskSelection(fields.input_type, tuple(fields.output_types))
    return [
        CreateProblem(_payload("config", *problem.path), problem.code)
        for problem in validate_task_config(fields.config, selection, rules.config)
    ]


def _columns(fields: TaskCreateFields, rules: TaskCreateRules) -> list[CreateProblem]:
    roles = fields.field_roles
    problems: list[CreateProblem] = []
    if any(not name.strip() for name in roles):
        problems.append(CreateProblem(_payload("fieldRoles"), "blank"))
    if any(len(name) > COLUMN_NAME_MAX_LENGTH for name in roles):
        problems.append(CreateProblem(_payload("fieldRoles"), "too_long"))
    counts = {i.key: i.input_field_count for i in rules.options.input_types()}
    expected = counts.get(fields.input_type)
    inputs = sum(1 for role in roles.values() if role == "input")
    if expected is not None and inputs != expected:
        problems.append(CreateProblem(_payload("fieldRoles"), "input_count_mismatch"))
    title = fields.list_title
    if title is not None and title not in roles:
        problems.append(CreateProblem(_payload("listTitle"), "not_a_column"))
    elif title is not None and roles[title] == "output":
        problems.append(CreateProblem(_payload("listTitle"), "role_not_allowed"))
    thread = fields.thread_fields
    if thread is not None:
        for alias, value in (
            ("column", thread.column),
            ("text", thread.text),
            ("speaker", thread.speaker),
            ("turnId", thread.turn_id),
            ("replyTo", thread.reply_to),
        ):
            if value is not None and value not in roles:
                problems.append(CreateProblem(_payload("threadFields", alias), "not_a_column"))
    return problems


def _settings(fields: TaskCreateFields) -> list[CreateProblem]:
    problems: list[CreateProblem] = []
    count = fields.dataset_record_count
    if count < DATASET_MIN_RECORDS:
        problems.append(CreateProblem(_payload("datasetRecordCount"), "too_few_records"))
    if not 1 <= fields.sampling_value < count:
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
) -> list[CreateProblem]:
    """Check a create request against the configuration; a pure function.

    It reads neither the attachments' bytes nor any database, changes nothing and raises
    nothing.

    Args:
        fields: The validated ``payload``.
        attachments: The attachments of both groups.
        rules: The creation options and declarations to check against.

    Returns:
        Every problem: the name, the first step's choice, the whole configuration, the
        column roles, the list title and thread columns, the record count, the sample,
        the two guideline texts, then each attachment group's count and each attachment
        by index. Empty when the request may be written.
    """
    problems: list[CreateProblem] = []
    if not fields.name.strip():
        problems.append(CreateProblem(_payload("name"), "blank"))
    elif len(fields.name) > TASK_NAME_MAX_LENGTH:
        problems.append(CreateProblem(_payload("name"), "too_long"))
    problems.extend(_first_step(fields, rules))
    problems.extend(_config(fields, rules))
    problems.extend(_columns(fields, rules))
    problems.extend(_settings(fields))
    problems.extend(_attachments(attachments))
    return problems
