"""The New Task creation options (spec 03-02; task-new-basics design 決策 1).

``TaskCreationService`` turns the creation options, the output-type catalog and the
settings declarations into the response of one language. It is synchronous, reads no
database and never commits; the route's authorization dependency is the only database
read. Every field is built the same way whatever its kind: the declaration already holds
the response's parameter names (task-new-output-settings design D1).
"""

from typing import Any

from pydantic import TypeAdapter

from app.modules.task.creation_options import (
    DATASET_FILE_MAX_BYTES,
    DATASET_MIN_RECORDS,
    TASK_CREATION_OPTIONS,
    TASK_NAME_MAX_LENGTH,
    TaskCreationOptions,
)
from app.modules.task.output_settings import (
    OUTPUT_SETTINGS_CATALOG,
    FieldEntry,
    OutputSettingsCatalog,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.schemas import (
    TaskAutoInputGuess,
    TaskCategoryOption,
    TaskCreationLimits,
    TaskCreationOptionsData,
    TaskCreationOutputType,
    TaskInputTypeOption,
    TaskOutputSettings,
    TaskRejectedKey,
    TaskSettingField,
)

__all__ = ["TaskCreationService", "get_task_creation_service"]

_FIELD: TypeAdapter[TaskSettingField] = TypeAdapter(TaskSettingField)


def _field(field: FieldEntry, locale: str) -> TaskSettingField:
    """Return one declared field in ``locale``, shaped by its kind."""
    payload: dict[str, Any] = {
        "key": field.key,
        "kind": field.kind,
        "label": field.labels[locale],
        "required": field.required,
        "hint": field.hints[locale] if field.hints is not None else None,
        **field.constraints,
        **{
            name: texts[locale] if texts is not None else None
            for name, texts in field.texts.items()
        },
        "default": field.default_for(locale),
    }
    if field.options:
        payload["options"] = [
            {"value": value, "label": labels[locale]} for value, labels in field.options.items()
        ]
    return _FIELD.validate_python(payload)


class TaskCreationService:
    """Builds the New Task creation options from configuration only."""

    def __init__(
        self,
        *,
        options: TaskCreationOptions,
        catalog: OutputTypeCatalog,
        settings: OutputSettingsCatalog,
    ) -> None:
        """Create the service.

        Args:
            options: The categories, input types and guess rule; validated against
                ``catalog`` when built.
            catalog: The catalog that names the output types.
            settings: The settings declarations; validated against ``catalog`` when
                built.
        """
        self._options = options
        self._catalog = catalog
        self._settings_catalog = settings

    def _settings(self, key: str, locale: str) -> TaskOutputSettings:
        """Return the settings declaration of ``key`` in ``locale``, shared fields last."""
        entry = self._settings_catalog.declaration(key)
        fields = (*entry.fields, *self._settings_catalog.common_fields())
        return TaskOutputSettings(
            preview=entry.preview,
            renders_input=entry.renders_input,
            renders_evidence=entry.renders_evidence,
            shows_preview_title=entry.shows_preview_title,
            preview_order=entry.preview_order,
            fields=[_field(field, locale) for field in fields],
            rejected_keys=[
                TaskRejectedKey(key=item.key, message=item.messages[locale])
                for item in entry.rejected_keys
            ],
            retired_keys=list(entry.retired_keys),
        )

    def options(self, locale: str) -> TaskCreationOptionsData:
        """Return the creation options named in ``locale``, in configuration order.

        Args:
            locale: A supported language, as resolved for the request.

        Returns:
            The categories with their output types and their settings declarations, the
            input types, the guess rule and the three limits.

        Raises:
            KeyError: ``locale`` is not supported, or the options refer to a key the
                catalog or the settings declarations do not hold.
        """
        guess = self._options.auto_input_guess()
        return TaskCreationOptionsData(
            categories=[
                TaskCategoryOption(
                    key=category.key,
                    name=category.name(locale),
                    selection=category.selection,
                    output_types=[
                        TaskCreationOutputType(
                            key=key,
                            name=self._catalog.name(key, locale),
                            settings=self._settings(key, locale),
                        )
                        for key in category.output_types
                    ],
                )
                for category in self._options.categories()
            ],
            input_types=[
                TaskInputTypeOption(
                    key=entry.key,
                    name=entry.name(locale),
                    input_field_count=entry.input_field_count,
                )
                for entry in self._options.input_types()
            ],
            auto_input_guess=TaskAutoInputGuess(
                cues=list(guess.cues), limit_without_input_type=guess.limit_without_input_type
            ),
            limits=TaskCreationLimits(
                task_name_max_length=TASK_NAME_MAX_LENGTH,
                dataset_file_max_bytes=DATASET_FILE_MAX_BYTES,
                dataset_min_records=DATASET_MIN_RECORDS,
            ),
        )


def get_task_creation_service() -> TaskCreationService:
    """FastAPI dependency: the service over the shipped options, catalog and declarations.

    The three were checked against one another when loaded. A test serves a stand-in
    configuration with ``app.dependency_overrides``.
    """
    return TaskCreationService(
        options=TASK_CREATION_OPTIONS,
        catalog=OUTPUT_TYPE_CATALOG,
        settings=OUTPUT_SETTINGS_CATALOG,
    )
