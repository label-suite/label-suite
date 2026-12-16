"""Request and response schemas of the task module (``api-contract.md``).

A package rather than one file so each file stays within the 400-line limit (B11);
import-linter still treats ``app.modules.task.schemas`` as one layer. Callers import from
here, not from the submodules.

Every response lists its fields explicitly (security-agent-rules S4); nothing returns an
ORM object, and no schema carries an answer of any kind (Hard Rule 6).
"""

from app.modules.task.schemas.creation_options import (
    BooleanField,
    ChoiceField,
    DimensionField,
    DimensionListField,
    FieldKind,
    LabelListField,
    LabelTreeField,
    NumberField,
    PrefillShape,
    PreviewKind,
    TagListField,
    TaskAutoInputGuess,
    TaskCategoryOption,
    TaskCreationLimits,
    TaskCreationOptionsData,
    TaskCreationOutputType,
    TaskDimension,
    TaskDimensionKeys,
    TaskEntitySource,
    TaskInputTypeOption,
    TaskLabelItem,
    TaskLabelNode,
    TaskOutputSettings,
    TaskPrefillDeclaration,
    TaskRejectedKey,
    TaskSettingChoice,
    TaskSettingField,
    TextField,
)
from app.modules.task.schemas.listing import (
    MAX_TASK_LIST_LIMIT,
    OutputTypeOption,
    TaskListAccessData,
    TaskListItem,
    TaskListKeyword,
    TaskListQuery,
    TaskOutputTypeCatalogData,
)

__all__ = [
    "MAX_TASK_LIST_LIMIT",
    "FieldKind",
    "PrefillShape",
    "PreviewKind",
    "OutputTypeOption",
    "TaskAutoInputGuess",
    "TaskCategoryOption",
    "TaskCreationLimits",
    "TaskCreationOptionsData",
    "BooleanField",
    "ChoiceField",
    "DimensionField",
    "DimensionListField",
    "LabelListField",
    "LabelTreeField",
    "NumberField",
    "TagListField",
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
    "TaskListAccessData",
    "TaskListItem",
    "TaskListKeyword",
    "TaskListQuery",
    "TaskOutputTypeCatalogData",
]
