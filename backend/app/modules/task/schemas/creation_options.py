"""New Task creation-options schemas of the task module (schemas layer; api-contract.md).

``TaskCreationOptionsData`` is what the New Task page offers, from the platform's
configuration only: categories, input types, the input guess, the limits and each output
type's settings declaration and agreement metric. The metric and its default threshold are
the same on the whole platform; a task's own thresholds are never part of it. No user, task,
dataset or answer content is part of it (Hard Rule 6).
"""

from typing import Annotated, Literal

from pydantic import Field, WithJsonSchema

from app.core.schemas import ResponseModel

__all__ = [
    "BooleanField",
    "ChoiceField",
    "DimensionField",
    "DimensionListField",
    "FieldKind",
    "LabelListField",
    "LabelTreeField",
    "NumberField",
    "PrefillShape",
    "PreviewKind",
    "TagListField",
    "TaskAgreementMetricOption",
    "TaskAutoInputGuess",
    "TaskCategoryOption",
    "TaskCreationLimits",
    "TaskCreationOptionsData",
    "TaskCreationOutputType",
    "TaskDimension",
    "TaskDimensionKeys",
    "TaskEntitySource",
    "TaskInputTypeOption",
    "TaskLabelItem",
    "TaskLabelNode",
    "TaskOutputSettings",
    "TaskPrefillDeclaration",
    "TaskRejectedKey",
    "TaskSettingChoice",
    "TaskSettingField",
    "TextField",
]

FieldKind = Literal[
    "label_list",
    "label_tree",
    "tag_list",
    "choice",
    "boolean",
    "number",
    "text",
    "dimension",
    "dimension_list",
]
"""The closed set of settings-field kinds; each kind has its own editor, value and checks."""

PreviewKind = Literal[
    "span_tagging",
    "entity_spans",
    "relation_triples",
    "single_choice",
    "tree_choice",
    "slider",
    "slider_list",
    "free_text",
]
"""The closed set of preview interactions; the frontend picks a preview component by it."""

type PrefillShape = Literal[
    "label",
    "label_list",
    "label_paths",
    "spans",
    "triples",
    "number",
    "number_map",
    "text",
]
"""The closed set of dataset shapes an output type can take values from.

A ``type`` alias, so OpenAPI names it as its own component for the frontend's exhaustive
checks.
"""

JsonNumber = Annotated[int | float, WithJsonSchema({"type": "number"})]
"""A JSON number: an integer stays an integer, a fraction stays a fraction."""


class TaskLabelItem(ResponseModel):
    """One item of a label list: its name and its ``#RRGGBB`` colour."""

    name: str
    color: str


class TaskLabelNode(ResponseModel):
    """One node of a label tree; ``id`` is unique in the tree, ``children`` may be empty."""

    id: str
    name: str
    color: str | None
    children: list["TaskLabelNode"]


class TaskSettingChoice(ResponseModel):
    """One option of a ``choice`` field: the stored value and its label in one language."""

    value: str
    label: str


class TaskDimension(ResponseModel):
    """One dimension: its name and its bounds and step, which may be fractions."""

    name: str
    min: JsonNumber
    max: JsonNumber
    step: JsonNumber


class TaskDimensionKeys(ResponseModel):
    """The four settings keys a ``dimension`` field spreads into."""

    name: str
    min: str
    max: str
    step: str


class _SettingField(ResponseModel):
    """What every settings field has; ``label`` and ``hint`` are in one language."""

    key: str
    kind: FieldKind
    label: str
    required: bool
    hint: str | None


class LabelListField(_SettingField):
    """A list of named, coloured labels; ``add_label`` names its add button."""

    kind: Literal["label_list"]
    add_label: str
    default: list[TaskLabelItem]


class LabelTreeField(_SettingField):
    """A tree of labels; ``add_label`` names its add-root button.

    ``max_depth`` counts the roots as level 1; ``max_text_length`` limits a node's id and
    its name, each in code points. The default and every template keep all three.
    """

    kind: Literal["label_tree"]
    add_label: str
    max_depth: int
    max_nodes: int
    max_text_length: int
    default: list[TaskLabelNode]


class TagListField(_SettingField):
    """A list of free tags."""

    kind: Literal["tag_list"]
    placeholder: str | None
    default: list[str]


class ChoiceField(_SettingField):
    """One value out of at least two options; ``default`` is one of their values."""

    kind: Literal["choice"]
    options: list[TaskSettingChoice]
    default: str


class BooleanField(_SettingField):
    """A switch."""

    kind: Literal["boolean"]
    default: bool
    always_on: bool  # it cannot be turned off


class NumberField(_SettingField):
    """A number, at least ``minimum`` when set, whole when ``integer``; may be null if optional."""

    kind: Literal["number"]
    minimum: JsonNumber | None
    integer: bool
    default: JsonNumber | None


class TextField(_SettingField):
    """A text of at most ``max_length`` code points when set; ``default`` in one language."""

    kind: Literal["text"]
    max_length: int | None
    default: str


class DimensionField(_SettingField):
    """One dimension spread into the four settings keys ``dimension_keys`` names."""

    kind: Literal["dimension"]
    dimension_keys: TaskDimensionKeys
    default: TaskDimension


class DimensionListField(_SettingField):
    """A list of at least ``min_items`` dimensions."""

    kind: Literal["dimension_list"]
    min_items: int
    default: list[TaskDimension]


TaskSettingField = Annotated[
    LabelListField
    | LabelTreeField
    | TagListField
    | ChoiceField
    | BooleanField
    | NumberField
    | TextField
    | DimensionField
    | DimensionListField,
    Field(discriminator="kind"),
]
"""One settings field, told apart by ``kind``."""


class TaskRejectedKey(ResponseModel):
    """A key a settings fragment must not carry, with what to tell the creator."""

    key: str
    message: str


class TaskPrefillDeclaration(ResponseModel):
    """What an output type takes from a dataset in step two.

    Attributes:
        shapes: The dataset shapes it takes, at least one, none repeated.
        seeds: The field key the data seeds, or ``None`` when only the preview starts
            from the data.
        selection_limit: The own ``number`` field key holding how many nodes one record
            may select; a record selecting more blocks the step. ``None`` when there is
            no such check.
    """

    shapes: list[PrefillShape]
    seeds: str | None
    selection_limit: str | None


class TaskEntitySource(ResponseModel):
    """Where an output type's entities can come from when both are chosen.

    Attributes:
        key: The settings key recording the source; never a field key.
        output_type: The source output type's key.
    """

    key: str
    output_type: str


class TaskOutputSettings(ResponseModel):
    """One output type's settings declaration in the request's language.

    Attributes:
        preview: The preview interaction; the frontend picks the component by it.
        renders_input: Whether its preview shows the input itself.
        renders_evidence: Whether its preview shows the background reference on top.
        shows_preview_title: Whether its preview card has the output type's name.
        preview_order: Its place among the previews, smaller first; never tied.
        fields: The panel fields in order; the shared ``allow_bypass`` comes last.
        rejected_keys: Keys a fragment carrying them is wrong for.
        retired_keys: Old keys removed when settings are read in; never a field key.
        template: Its default template, a whole settings fragment whose ``text`` values
            are in the request's language; ``None`` when its defaults are the template.
        prefill: What it takes from a dataset, or ``None`` when it takes nothing.
        entity_source: Where its entities can come from, or ``None``.
    """

    preview: PreviewKind
    renders_input: bool
    renders_evidence: bool
    shows_preview_title: bool
    preview_order: int
    fields: list[TaskSettingField]
    rejected_keys: list[TaskRejectedKey]
    retired_keys: list[str]
    template: dict[str, object] | None
    prefill: TaskPrefillDeclaration | None
    entity_source: TaskEntitySource | None


class TaskAgreementMetricOption(ResponseModel):
    """The agreement metric registered for an output type; the same on the whole platform.

    Attributes:
        name: The metric's name in the request's language.
        default_threshold: The default threshold, 0 to 1; ``None`` when there is none yet.
    """

    name: str
    default_threshold: float | None


class TaskCreationOutputType(ResponseModel):
    """One output type offered under a New Task category, named in one language.

    It carries no tag ``group``: that belongs to the task list, not to the categories.

    Attributes:
        key: The output-type catalog key.
        name: The catalog name of the key in the request's language.
        settings: Its settings declaration.
        agreement_metric: Its agreement metric, or ``None`` when it never has an
            automatic one.
    """

    key: str
    name: str
    settings: TaskOutputSettings
    agreement_metric: TaskAgreementMetricOption | None


class TaskCategoryOption(ResponseModel):
    """One New Task category and the output types under it, in configuration order.

    Attributes:
        key: The stable key, lower-case letters and underscores only.
        name: The name in the request's language.
        selection: ``single`` when one of its output types may be chosen, ``multiple``
            when any number may.
        dry_run_sample_ratio: The share of the dataset step three pre-fills as the
            per-round sample, above 0 and below 1; the largest of the chosen categories
            applies.
        output_types: Its output types; each output type sits in exactly one category.
    """

    key: str
    name: str
    selection: Literal["single", "multiple"]
    dry_run_sample_ratio: float
    output_types: list[TaskCreationOutputType]


class TaskInputTypeOption(ResponseModel):
    """One input type of a new task.

    Attributes:
        key: The stable key, the task configuration's ``input_type``.
        name: The name in the request's language.
        input_field_count: How many input fields it takes exactly; positive.
        item_name_fallbacks: One name per input field in the request's language, used
            when the dataset gives none; ``None`` when it has no item names.
    """

    key: str
    name: str
    input_field_count: int
    item_name_fallbacks: list[str] | None


class TaskAutoInputGuess(ResponseModel):
    """The rule for guessing input fields from column names; nothing else is guessed.

    Attributes:
        cues: Lower-case words; a column whose name contains one, ignoring case, matches.
        limit_without_input_type: How many input fields are guessed before an input type
            is chosen; afterwards the input type's ``input_field_count`` is the limit.
    """

    cues: list[str]
    limit_without_input_type: int


class TaskCreationLimits(ResponseModel):
    """The limits of the New Task steps.

    Attributes:
        task_name_max_length: The most characters a task name may have.
        dataset_file_max_bytes: The largest dataset file, in bytes.
        dataset_min_records: The fewest records the merged dataset may have.
        config_file_max_bytes: The largest settings file step two reads, in bytes.
        item_name_max_length: The most code points of each item-pair name.
        prefill_distinct_values_max: The most distinct values a single-label column
            may seed.
        guideline_text_max_length: The most code points of each guideline text.
        guideline_attachments_max_count: The most attachments each guideline group may
            have.
        guideline_attachment_max_bytes: The largest guideline attachment, in bytes; also
            the largest supporting document of a review.
        dataset_files_max_count: The most source files of one dataset.
        dataset_total_max_bytes: The most bytes of all source files together.
        dataset_max_records: The most records of all source files together.
        dataset_record_max_bytes: The most bytes one record takes in its file.
        dataset_max_columns: The most first-level columns of one source file.
        review_basis_max_length: The most code points of a review's reasons.
    """

    task_name_max_length: int
    dataset_file_max_bytes: int
    dataset_min_records: int
    config_file_max_bytes: int
    item_name_max_length: int
    prefill_distinct_values_max: int
    guideline_text_max_length: int
    guideline_attachments_max_count: int
    guideline_attachment_max_bytes: int
    dataset_files_max_count: int
    dataset_total_max_bytes: int
    dataset_max_records: int
    dataset_record_max_bytes: int
    dataset_max_columns: int
    review_basis_max_length: int


class TaskCreationOptionsData(ResponseModel):
    """What the New Task page offers, from the platform's configuration only.

    No user, task, dataset or permission-matrix content is part of it.

    Attributes:
        categories: The categories, in configuration order.
        input_types: The input types, in configuration order.
        auto_input_guess: The rule for guessing input fields.
        limits: The limits.
    """

    categories: list[TaskCategoryOption]
    input_types: list[TaskInputTypeOption]
    auto_input_guess: TaskAutoInputGuess
    limits: TaskCreationLimits
