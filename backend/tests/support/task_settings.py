"""Shared content for the task-settings tests (spec task-settings; api-contract.md).

``stored_settings`` builds the ``StoredSettings`` of a task created from
``tests/support/task_create.payload``, the way the settings service reads it back;
``RULES`` is the shipped creation options and declarations. ``declared_keys`` and
``entity_source_pair`` read output-type keys from the shipped declarations, so the tests
name no output type of their own (Hard Rule 5). The data is made up and holds no
ground-truth answer (Hard Rule 6).
"""

from collections.abc import Mapping
from typing import Any

from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.schemas import TaskCreateFields
from app.modules.task.service.task_create_payload import config_payload_of
from app.modules.task.task_create_rules import TaskCreateRules
from app.modules.task.task_settings_rules import StoredSettings
from tests.support.task_create import payload

__all__ = [
    "RULES",
    "category_of",
    "declared_keys",
    "entity_source_pair",
    "fragments",
    "stored_settings",
]

RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)
"""The rules over the shipped configuration."""


def stored_settings(*, sampling_value: int = 12, **fields: Any) -> StoredSettings:
    """Return the stored settings of a task created from ``payload(**fields)``."""
    body = TaskCreateFields.model_validate(payload(**fields))
    return StoredSettings.from_payload(
        name=body.name, sampling_value=sampling_value, payload=config_payload_of(body)
    )


def declared_keys() -> tuple[str, ...]:
    """Return every output-type key the shipped declarations hold, in catalog order."""
    return tuple(OUTPUT_TYPE_CATALOG.keys())


def category_of(output_type: str) -> str:
    """Return the key of the category ``output_type`` belongs to."""
    for category in TASK_CREATION_OPTIONS.categories():
        if output_type in category.output_types:
            return category.key
    raise KeyError(output_type)


def entity_source_pair() -> tuple[str, str, str]:
    """Return ``(output type, its source output type, the fragment key)`` of a declaration
    with an entity source."""
    for key in declared_keys():
        source = OUTPUT_SETTINGS_CATALOG.declaration(key).entity_source
        if source is not None:
            return key, source.output_type, source.key
    raise LookupError("no declaration has an entity source")


def fragments(config: Mapping[str, Any]) -> dict[str, Any]:
    """Return a whole configuration's fragments by output type."""
    return {item["type"]: item["config"] for item in config["outputs"]}
