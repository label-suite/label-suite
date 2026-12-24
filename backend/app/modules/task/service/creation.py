"""The New Task creation options (spec 03-02; task-new-basics design 決策 1).

``TaskCreationService`` turns the creation options, the output-type catalog and the
settings declarations into the response of one language. It is synchronous, reads no
database and never commits; the route's authorization dependency is the only database
read. Every field is built the same way whatever its kind: the declaration already holds
the response's parameter names (task-new-output-settings design D1).
"""

from collections.abc import Collection
from typing import Any

from pydantic import TypeAdapter

from app.modules.task.creation_options import (
    CONFIG_FILE_MAX_BYTES,
    DATASET_FILE_MAX_BYTES,
    DATASET_FILES_MAX_COUNT,
    DATASET_MAX_COLUMNS,
    DATASET_MAX_RECORDS,
    DATASET_MIN_RECORDS,
    DATASET_RECORD_MAX_BYTES,
    DATASET_TOTAL_MAX_BYTES,
    GUIDELINE_ATTACHMENT_MAX_BYTES,
    GUIDELINE_ATTACHMENTS_MAX_COUNT,
    GUIDELINE_TEXT_MAX_LENGTH,
    ITEM_NAME_MAX_LENGTH,
    PREFILL_DISTINCT_VALUES_MAX,
    REVIEW_BASIS_MAX_LENGTH,
    TASK_CREATION_OPTIONS,
    TASK_NAME_MAX_LENGTH,
    InputTypeEntry,
    TaskCreationOptions,
)
from app.modules.task.output_settings import (
    OUTPUT_SETTINGS_CATALOG,
    FieldEntry,
    OutputSettingsCatalog,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.schemas import (
    TaskAgreementMetricOption,
    TaskAutoInputGuess,
    TaskCategoryOption,
    TaskCreationLimits,
    TaskCreationOptionsData,
    TaskCreationOutputType,
    TaskEntitySource,
    TaskInputTypeOption,
    TaskOutputSettings,
    TaskPrefillDeclaration,
    TaskRejectedKey,
    TaskSettingField,
)

__all__ = ["TaskCreationService", "get_task_creation_service"]

_FIELD: TypeAdapter[TaskSettingField] = TypeAdapter(TaskSettingField)


def _field(field: FieldEntry, locale: str, always_on_keys: Collection[str]) -> TaskSettingField:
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
    if field.kind == "boolean":
        payload["alwaysOn"] = field.key in always_on_keys
    if field.kind == "label_tree":
        payload.update(
            maxDepth=field.max_depth,
            maxNodes=field.max_nodes,
            maxTextLength=field.max_text_length,
        )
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
        """Return the settings declaration of ``key`` in ``locale``, shared fields last.

        The template's ``text`` values are in ``locale``; the prefill shapes and the
        entity source do not follow the language.
        """
        entry = self._settings_catalog.declaration(key)
        fields = (*entry.fields, *self._settings_catalog.common_fields())
        prefill, source = entry.prefill, entry.entity_source
        return TaskOutputSettings(
            preview=entry.preview,
            renders_input=entry.renders_input,
            renders_evidence=entry.renders_evidence,
            shows_preview_title=entry.shows_preview_title,
            preview_order=entry.preview_order,
            fields=[_field(field, locale, entry.always_on_keys) for field in fields],
            rejected_keys=[
                TaskRejectedKey(key=item.key, message=item.messages[locale])
                for item in entry.rejected_keys
            ],
            retired_keys=list(entry.retired_keys),
            template=entry.template.settings_for(locale) if entry.template else None,
            prefill=TaskPrefillDeclaration(
                shapes=list(prefill.shapes),
                seeds=prefill.seeds,
                selection_limit=prefill.selection_limit,
            )
            if prefill
            else None,
            entity_source=TaskEntitySource(key=source.key, output_type=source.output_type)
            if source
            else None,
        )

    def _agreement_metric(self, key: str, locale: str) -> TaskAgreementMetricOption | None:
        """Return the metric registered for ``key`` in ``locale``, or ``None``."""
        metric = self._catalog.iaa_metric(key)
        if metric is None:
            return None
        return TaskAgreementMetricOption(
            name=metric.names[locale], default_threshold=metric.default_threshold
        )

    @staticmethod
    def _input_type(entry: InputTypeEntry, locale: str) -> TaskInputTypeOption:
        """Return one input type in ``locale`` with its fallback item names, if any."""
        names = entry.item_names(locale)
        return TaskInputTypeOption(
            key=entry.key,
            name=entry.name(locale),
            input_field_count=entry.input_field_count,
            item_name_fallbacks=list(names) if names is not None else None,
        )

    def options(self, locale: str) -> TaskCreationOptionsData:
        """Return the creation options named in ``locale``, in configuration order.

        Args:
            locale: A supported language, as resolved for the request.

        Returns:
            The categories with their output types, each with its settings declaration and
            agreement metric, the input types with their fallback item names, the guess
            rule and the limits.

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
                    dry_run_sample_ratio=category.dry_run_sample_ratio,
                    output_types=[
                        TaskCreationOutputType(
                            key=key,
                            name=self._catalog.name(key, locale),
                            settings=self._settings(key, locale),
                            agreement_metric=self._agreement_metric(key, locale),
                        )
                        for key in category.output_types
                    ],
                )
                for category in self._options.categories()
            ],
            input_types=[self._input_type(entry, locale) for entry in self._options.input_types()],
            auto_input_guess=TaskAutoInputGuess(
                cues=list(guess.cues), limit_without_input_type=guess.limit_without_input_type
            ),
            limits=TaskCreationLimits(
                task_name_max_length=TASK_NAME_MAX_LENGTH,
                dataset_file_max_bytes=DATASET_FILE_MAX_BYTES,
                dataset_min_records=DATASET_MIN_RECORDS,
                config_file_max_bytes=CONFIG_FILE_MAX_BYTES,
                item_name_max_length=ITEM_NAME_MAX_LENGTH,
                prefill_distinct_values_max=PREFILL_DISTINCT_VALUES_MAX,
                guideline_text_max_length=GUIDELINE_TEXT_MAX_LENGTH,
                guideline_attachments_max_count=GUIDELINE_ATTACHMENTS_MAX_COUNT,
                guideline_attachment_max_bytes=GUIDELINE_ATTACHMENT_MAX_BYTES,
                dataset_files_max_count=DATASET_FILES_MAX_COUNT,
                dataset_total_max_bytes=DATASET_TOTAL_MAX_BYTES,
                dataset_max_records=DATASET_MAX_RECORDS,
                dataset_record_max_bytes=DATASET_RECORD_MAX_BYTES,
                dataset_max_columns=DATASET_MAX_COLUMNS,
                review_basis_max_length=REVIEW_BASIS_MAX_LENGTH,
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
