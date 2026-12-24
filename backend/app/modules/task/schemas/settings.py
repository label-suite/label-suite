"""Task-settings schemas of the task module (schemas layer; api-contract.md).

The requests are the whole of one section, camelCase only, with every undeclared field
refused; their checks against the stored settings are rules, not schema, so a value the
rules refuse is a ``400``, not a ``422``.

The detail is an explicit allowlist (security-agent-rules S4) of nineteen fields: the
stored name, three choices, column roles and their order, list title, thread columns, whole
configuration and configuration file name, the creator as named now, two times, the
opaque ``revision``, the guideline, sampling and review sections with the reset marks, and the
total of the bound dataset.
Project leaders and reviewers get the same fields: both guideline groups (the reviewer
group may hold grading notes, so annotators never reach this read), the sampling values
with the last isolation change and each output type's agreement thresholds, and only the
counts of the review roster. No declared count, row source, member, Email, storage key or
identifier is part of it, and no answer of any kind (Hard Rule 6).
"""

from typing import Annotated, Any, Literal

from pydantic import Field, StrictBool, StrictStr

from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.task.schemas.task_create import FIELD_ROLES_MAX_KEYS, FieldRole, TaskThreadFields

__all__ = [
    "TASK_SETTINGS_REQUEST_MAX_BYTES",
    "Revision",
    "StoredFieldRole",
    "TaskAgreementThresholdData",
    "TaskAgreementThresholdResetData",
    "TaskBasicInfoDraft",
    "TaskBasicInfoImpactData",
    "TaskBasicInfoUpdate",
    "GuidelineGroup",
    "ResetSetting",
    "TaskCreatorData",
    "TaskGuidelineAttachmentData",
    "TaskGuidelineData",
    "TaskGuidelineGroupData",
    "TaskIsolationChangeData",
    "TaskLabelConfigUpdate",
    "TaskReviewSummaryData",
    "TaskSamplingData",
    "TaskSettingResetData",
    "TaskSettingsDetailData",
]

TASK_SETTINGS_REQUEST_MAX_BYTES = 2 * 1024 * 1024
"""The largest body a task-settings write reads, in bytes."""

Revision = Annotated[StrictStr, Field(min_length=1, max_length=64)]
"""The opaque version a save sends back as it was read."""

StoredFieldRole = Literal["evidence", "input", "output"]
"""A stored column role; ``unused`` columns are not stored."""


class TaskCreatorData(ResponseModel):
    """How the task's creator is named now; exactly one of the two is set.

    Attributes:
        name: The creator's current name; ``None`` once the account is deleted.
        deleted_code: The deleted account's six-character code; ``None`` otherwise.
    """

    name: str | None
    deleted_code: str | None


GuidelineGroup = Literal["annotator", "reviewer"]
"""The two guideline groups, as the attachment download names them."""

ResetSetting = Literal["samplingValue"]
"""A setting a basic-info save reset and that has not been saved again since."""


class TaskGuidelineAttachmentData(ResponseModel):
    """One attachment of a guideline group; never its storage key.

    Attributes:
        index: Its place in the group, from 0; the download and the save name it so.
        file_name: The original file name, for display only.
        media_type: The stored media type.
        byte_size: Its size in bytes.
    """

    index: int
    file_name: str
    media_type: str
    byte_size: int


class TaskGuidelineGroupData(ResponseModel):
    """One group of the current guideline.

    Attributes:
        text: The guideline text; an empty string means none.
        attachments: The attachments in upload order; empty when there is none.
    """

    text: str
    attachments: list[TaskGuidelineAttachmentData]


class TaskGuidelineData(ResponseModel):
    """The task's current guideline version and whether it is shown before annotating.

    Attributes:
        version_no: The current version number, at least 1.
        force_guideline: Whether the guideline is shown before annotating starts.
        annotator: The annotator group.
        reviewer: The reviewer group.
    """

    version_no: int
    force_guideline: bool
    annotator: TaskGuidelineGroupData
    reviewer: TaskGuidelineGroupData


class TaskIsolationChangeData(ResponseModel):
    """The last change of the task's data isolation.

    Attributes:
        changed_at: When it changed (UTC).
        changed_by: Who changed it, as named now.
        before: Whether isolation was on before.
        after: Whether isolation is on after.
    """

    changed_at: Timestamp
    changed_by: TaskCreatorData
    before: bool
    after: bool


class TaskAgreementThresholdData(ResponseModel):
    """The agreement threshold of one of the task's output types.

    Attributes:
        output_type: The output type's key.
        target_threshold: What the project leader filled in, as stored; ``None`` when
            nothing was.
        effective_threshold: The threshold in force: the target, or the registered default
            without one. ``None`` when the output type has no default, even if a target is
            stored; no number stands in for it.
        was_reset: Whether a basic-info save reset it and the sampling section was not
            saved since.
    """

    output_type: str
    target_threshold: float | None
    effective_threshold: float | None
    was_reset: bool


class TaskSamplingData(ResponseModel):
    """The sampling section as stored.

    Attributes:
        sampling_value: Records sampled per round.
        latest_round_item_count: How many items the latest round of the current publication
            cycle drew; ``None`` for a draft.
        min_annotators: The fewest annotators per record, at least 2.
        isolation_enabled: Whether data isolation is on.
        isolation_last_change: The last change of isolation, or ``None`` when it never
            changed.
        agreement_thresholds: Exactly one item per output type, in the task's order.
    """

    sampling_value: int
    latest_round_item_count: int | None
    min_annotators: int
    isolation_enabled: bool
    isolation_last_change: TaskIsolationChangeData | None
    agreement_thresholds: list[TaskAgreementThresholdData]


class TaskReviewSummaryData(ResponseModel):
    """How many active reviewers the review roster holds; never who they are.

    Attributes:
        reviewer_count: The active reviewers on the roster.
        arbiter_count: Those of them who also arbitrate.
    """

    reviewer_count: int
    arbiter_count: int


class TaskSettingsDetailData(ResponseModel):
    """A task's basic info and label settings as stored, with their ``revision``.

    Attributes:
        name: The task name.
        categories: The chosen category keys, in order.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in the task's order.
        field_roles: Each used column and its role; only names, never data.
        field_order: The names of ``field_roles`` in the source file's order, because an object
            does not keep one; settings stored before there was an order have any.
        list_title: The list-title column, or ``None`` for automatic.
        thread_fields: The thread columns, or ``None``.
        config: The whole configuration (snake_case keys, as ``createTask`` sends it).
        config_file_name: The uploaded configuration file's name, or ``None``.
        created_by: The creator as named now.
        created_at: When the task was created (UTC).
        updated_at: When the task last changed (UTC).
        revision: The opaque version a save sends back.
        guideline: The current guideline.
        sampling: The sampling section.
        review: The counts of the review roster.
        reset_settings: The settings a basic-info save reset that were not saved again.
        total_item_count: How many records the task's dataset has, or ``None`` without one;
            never the count declared when the task was created.
    """

    name: str
    categories: list[str]
    input_type: str
    output_types: list[str]
    field_roles: dict[str, StoredFieldRole]
    field_order: list[str]
    list_title: str | None
    thread_fields: TaskThreadFields | None
    config: dict[str, Any]
    config_file_name: str | None
    created_by: TaskCreatorData
    created_at: Timestamp
    updated_at: Timestamp
    revision: str
    guideline: TaskGuidelineData
    sampling: TaskSamplingData
    review: TaskReviewSummaryData
    reset_settings: list[ResetSetting]
    total_item_count: int | None


class TaskLabelConfigUpdate(RequestModel):
    """The label settings section as one save.

    Attributes:
        revision: The ``revision`` last read.
        config: The whole configuration, keys in snake_case.
        config_file_name: The uploaded configuration file's name to keep, or ``None`` to
            keep the stored one.
    """

    revision: Revision
    config: dict[str, Any]
    config_file_name: StrictStr | None


class TaskBasicInfoDraft(RequestModel):
    """The basic info section as sent to the impact check; every field is required.

    Attributes:
        revision: The ``revision`` last read.
        name: The task name as typed.
        categories: The chosen category keys.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in the task's order.
        field_roles: Each stored column and its role; ``unused`` columns stop being stored.
        list_title: The list-title column, or ``None`` for automatic.
        thread_fields: The thread columns, or ``None`` when there is no thread.
    """

    revision: Revision
    name: StrictStr
    categories: list[StrictStr]
    input_type: StrictStr
    output_types: list[StrictStr]
    field_roles: Annotated[dict[str, FieldRole], Field(max_length=FIELD_ROLES_MAX_KEYS)]
    list_title: StrictStr | None
    thread_fields: TaskThreadFields | None


class TaskBasicInfoUpdate(TaskBasicInfoDraft):
    """The basic info section as one save.

    Attributes:
        acknowledge_resets: Whether the caller confirmed the values this save resets.
    """

    acknowledge_resets: StrictBool


class TaskSettingResetData(ResponseModel):
    """The sample a basic-info save would reset.

    Attributes:
        setting: Which kind of value it is.
        current: Its stored value.
        after: Its value after the save.
    """

    setting: Literal["samplingValue"]
    current: int
    after: int


class TaskAgreementThresholdResetData(ResponseModel):
    """One output type's threshold a basic-info save would reset.

    Attributes:
        setting: Which kind of value it is.
        output_type: The output type's key; still one of the task's after the save.
        current: The target threshold filled in, as stored.
        after: The registered default, in force after the save.
    """

    setting: Literal["agreementThreshold"]
    output_type: str
    current: float
    after: float


class TaskBasicInfoImpactData(ResponseModel):
    """What a basic-info save would reset; nothing was written.

    Attributes:
        resets: Each value that differs after the save, told apart by ``setting``: the
            sample first, then the thresholds in the order of the new output types; empty
            when there is none.
    """

    resets: list[
        Annotated[
            TaskSettingResetData | TaskAgreementThresholdResetData, Field(discriminator="setting")
        ]
    ]
