"""The multipart request of ``updateTaskDataset`` (router helper; #1200 api-contract.md).

One ``payload``, the new source files and the supporting documents of their reviews; the
parts are those of ``createTask`` (``creation_form``). The ``datasetFiles`` follow the kept
source files in the order sent, and a save that only removes files sends none.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Request

from app.modules.task.creation_form import (
    dataset_file_groups,
    file_part_schema,
    multipart_body_schema,
    received_dataset_files,
    review_evidence_schema,
)
from app.modules.task.creation_options import DATASET_FILES_MAX_COUNT
from app.modules.task.errors import (
    TaskSettingsInvalidError,
    TaskSettingsRequestTooLargeError,
)
from app.modules.task.multipart_form import FormLimits, multipart_form
from app.modules.task.schemas import (
    DATASET_FILES,
    REVIEW_EVIDENCE,
    TaskDatasetForm,
    TaskDatasetUpdateFields,
)

__all__ = [
    "get_task_dataset_form_limits",
    "task_dataset_form",
    "task_dataset_multipart_schema",
]


def get_task_dataset_form_limits() -> FormLimits:
    """FastAPI dependency: the size limits of one change, 602 MB of content."""
    return FormLimits(dataset_file_groups())


@asynccontextmanager
async def task_dataset_form(
    request: Request, *, limits: FormLimits
) -> AsyncIterator[TaskDatasetForm]:
    """Read one bounded change of the source files and close its spooled files on every exit.

    Args:
        request: The authorized request whose ``revision`` was compared; its body has not been
            read.
        limits: What ``get_task_dataset_form_limits`` returned.

    Yields:
        The validated ``payload`` and every file, each stream at position 0.

    Raises:
        TaskSettingsRequestTooLargeError: The request is over ``limits``.
        TaskSettingsInvalidError: A file or the files of a part together are over their limit.
        fastapi.exceptions.RequestValidationError: As ``multipart_form``.
    """
    async with multipart_form(
        request,
        TaskDatasetUpdateFields,
        limits=limits,
        too_large=TaskSettingsRequestTooLargeError,
        invalid=TaskSettingsInvalidError,
    ) as (fields, files):
        yield TaskDatasetForm(
            fields=fields,
            dataset_files=received_dataset_files(files[DATASET_FILES]),
            review_evidence=received_dataset_files(files[REVIEW_EVIDENCE]),
        )


def task_dataset_multipart_schema() -> dict[str, object]:
    """Describe the streamed request body of a save that changes the source files."""
    groups: dict[str, object] = {
        DATASET_FILES: file_part_schema(
            DATASET_FILES_MAX_COUNT,
            "New JSON source files, after the kept ones in source order; one for each entry of "
            "payload.dataset.files.",
        ),
        REVIEW_EVIDENCE: review_evidence_schema(),
    }
    return {"requestBody": multipart_body_schema(TaskDatasetUpdateFields, groups)}
