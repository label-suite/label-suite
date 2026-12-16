"""Task-settings schemas of the task module (schemas layer; api-contract.md).

The requests are the whole of one section, camelCase only, with every undeclared field
refused; their checks against the stored settings are rules, not schema, so a value the
rules refuse is a ``400``, not a ``422``.

The detail is an explicit allowlist (security-agent-rules S4) of thirteen fields: the
stored name, three choices, column roles, list title, thread columns, whole
configuration and configuration file name, the creator as named now, two times and the
opaque ``revision``. Project leaders and reviewers get the same fields. No dataset count,
row source, sample, isolation, guideline, member, version number or identifier is part
of it, and no answer of any kind (Hard Rule 6).
"""

from typing import Annotated, Any, Literal

from pydantic import Field, StrictBool, StrictStr

from app.core.schemas import RequestModel, ResponseModel, Timestamp
from app.modules.task.schemas.task_create import FIELD_ROLES_MAX_KEYS, FieldRole, TaskThreadFields

__all__ = [
    "TASK_SETTINGS_REQUEST_MAX_BYTES",
    "Revision",
    "StoredFieldRole",
    "TaskBasicInfoDraft",
    "TaskBasicInfoImpactData",
    "TaskBasicInfoUpdate",
    "TaskCreatorData",
    "TaskLabelConfigUpdate",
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


class TaskSettingsDetailData(ResponseModel):
    """A task's basic info and label settings as stored, with their ``revision``.

    Attributes:
        name: The task name.
        categories: The chosen category keys, in order.
        input_type: The chosen input type key.
        output_types: The chosen output type keys, in the task's order.
        field_roles: Each used column and its role; only names, never data.
        list_title: The list-title column, or ``None`` for automatic.
        thread_fields: The thread columns, or ``None``.
        config: The whole configuration (snake_case keys, as ``createTask`` sends it).
        config_file_name: The uploaded configuration file's name, or ``None``.
        created_by: The creator as named now.
        created_at: When the task was created (UTC).
        updated_at: When the task last changed (UTC).
        revision: The opaque version a save sends back.
    """

    name: str
    categories: list[str]
    input_type: str
    output_types: list[str]
    field_roles: dict[str, StoredFieldRole]
    list_title: str | None
    thread_fields: TaskThreadFields | None
    config: dict[str, Any]
    config_file_name: str | None
    created_by: TaskCreatorData
    created_at: Timestamp
    updated_at: Timestamp
    revision: str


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
        thread_fields: The thread columns, or ``None`` when there is no thread.
    """

    revision: Revision
    name: StrictStr
    categories: list[StrictStr]
    input_type: StrictStr
    output_types: list[StrictStr]
    field_roles: Annotated[dict[str, FieldRole], Field(max_length=FIELD_ROLES_MAX_KEYS)]
    thread_fields: TaskThreadFields | None


class TaskBasicInfoUpdate(TaskBasicInfoDraft):
    """The basic info section as one save.

    Attributes:
        acknowledge_resets: Whether the caller confirmed the values this save resets.
    """

    acknowledge_resets: StrictBool


class TaskSettingResetData(ResponseModel):
    """One value a basic-info save would reset.

    Attributes:
        setting: Which setting.
        current: Its stored value.
        after: Its value after the save.
    """

    setting: Literal["samplingValue"]
    current: int
    after: int


class TaskBasicInfoImpactData(ResponseModel):
    """What a basic-info save would reset; nothing was written.

    Attributes:
        resets: Each value that differs after the save; empty when there is none.
    """

    resets: list[TaskSettingResetData]
