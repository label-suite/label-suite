"""The New Task creation options (spec 03-02; task-new-basics design 決策 1).

``TaskCreationService`` turns the creation options and the output-type catalog into the
response of one language. It is synchronous, reads no database and never commits; the
route's authorization dependency is the only database read.
"""

from app.modules.task.creation_options import (
    DATASET_FILE_MAX_BYTES,
    DATASET_MIN_RECORDS,
    TASK_CREATION_OPTIONS,
    TASK_NAME_MAX_LENGTH,
    TaskCreationOptions,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.schemas import (
    TaskAutoInputGuess,
    TaskCategoryOption,
    TaskCreationLimits,
    TaskCreationOptionsData,
    TaskCreationOutputType,
    TaskInputTypeOption,
)

__all__ = ["TaskCreationService", "get_task_creation_service"]


class TaskCreationService:
    """Builds the New Task creation options from configuration only."""

    def __init__(self, *, options: TaskCreationOptions, catalog: OutputTypeCatalog) -> None:
        """Create the service.

        Args:
            options: The categories, input types and guess rule; validated against
                ``catalog`` when built.
            catalog: The catalog that names the output types.
        """
        self._options = options
        self._catalog = catalog

    def options(self, locale: str) -> TaskCreationOptionsData:
        """Return the creation options named in ``locale``, in configuration order.

        Args:
            locale: A supported language, as resolved for the request.

        Returns:
            The categories with their output types, the input types, the guess rule and
            the three limits.

        Raises:
            KeyError: ``locale`` is not supported, or the options refer to a key the
                catalog does not hold.
        """
        guess = self._options.auto_input_guess()
        return TaskCreationOptionsData(
            categories=[
                TaskCategoryOption(
                    key=category.key,
                    name=category.name(locale),
                    selection=category.selection,
                    output_types=[
                        TaskCreationOutputType(key=key, name=self._catalog.name(key, locale))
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
    """FastAPI dependency: the service over the shipped options and catalog.

    A test serves a stand-in configuration with ``app.dependency_overrides``.
    """
    return TaskCreationService(options=TASK_CREATION_OPTIONS, catalog=OUTPUT_TYPE_CATALOG)
