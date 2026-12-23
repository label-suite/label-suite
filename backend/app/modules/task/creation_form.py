"""The multipart request of ``createTask`` (router helper; api-contract §createTask Request).

``multipart_form`` reads it: one ``payload``, the two guideline attachment groups and, when
the task gets a dataset, its source files and the supporting documents of their reviews. The
order of the ``datasetFiles`` parts is the source order. Whether the parts belong together is
a rule and not a shape (``task_dataset_rules``), so a request with half a dataset is a
``400``, not a ``422``.
"""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Request

from app.modules.task.creation_options import (
    DATASET_FILE_MAX_BYTES,
    DATASET_FILES_MAX_COUNT,
    DATASET_TOTAL_MAX_BYTES,
    GUIDELINE_ATTACHMENT_MAX_BYTES,
    GUIDELINE_ATTACHMENTS_MAX_COUNT,
)
from app.modules.task.multipart_form import (
    PAYLOAD_MAX_BYTES,
    FileGroups,
    FormLimits,
    ReceivedFile,
    attachment_groups,
    guideline_attachments,
    multipart_form,
)
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    DATASET_FILES,
    REVIEW_EVIDENCE,
    TaskCreateDatasetFile,
    TaskCreateFields,
    TaskCreateForm,
)

__all__ = [
    "TASK_CREATE_PAYLOAD_MAX_BYTES",
    "get_task_create_request_limits",
    "task_create_form",
    "task_create_limits",
    "task_create_multipart_schema",
]


TASK_CREATE_PAYLOAD_MAX_BYTES = PAYLOAD_MAX_BYTES
"""The largest ``payload`` part of a create request, in bytes."""


def task_create_limits(
    *,
    payload_max_bytes: int = PAYLOAD_MAX_BYTES,
    attachment_max_bytes: int = GUIDELINE_ATTACHMENT_MAX_BYTES,
    dataset_max_bytes: int = DATASET_TOTAL_MAX_BYTES,
    dataset_file_max_bytes: int = DATASET_FILE_MAX_BYTES,
) -> FormLimits:
    """Return the limits of one create request; a test passes smaller ones.

    Args:
        payload_max_bytes: The largest ``payload`` part.
        attachment_max_bytes: The largest guideline attachment and supporting document.
        dataset_max_bytes: The most bytes of all source files together.
        dataset_file_max_bytes: The largest source file.
    """
    return FormLimits(
        (
            attachment_groups(attachment_max_bytes),
            FileGroups(
                (DATASET_FILES,),
                DATASET_FILES_MAX_COUNT,
                dataset_max_bytes,
                dataset_file_max_bytes,
            ),
            FileGroups(
                (REVIEW_EVIDENCE,),
                DATASET_FILES_MAX_COUNT,
                DATASET_FILES_MAX_COUNT * attachment_max_bytes,
                attachment_max_bytes,
            ),
        ),
        payload_max_bytes,
    )


def get_task_create_request_limits() -> FormLimits:
    """FastAPI dependency: the size limits of one create request, 1,002 MB of content."""
    return task_create_limits()


def task_create_multipart_schema() -> dict[str, object]:
    """Describe the streamed request body and the required ``Idempotency-Key`` header.

    ``payload`` refers to the ``TaskCreateFields`` component, which the router
    registers through ``OPENAPI_COMPONENT_MODELS``.
    """

    def files(count: int, description: str) -> dict[str, object]:
        return {
            "type": "array",
            "items": {"type": "string", "format": "binary"},
            "maxItems": count,
            "description": description,
        }

    properties: dict[str, object] = {
        "payload": {
            "type": "string",
            "contentMediaType": "application/json",
            "contentSchema": {"$ref": "#/components/schemas/TaskCreateFields"},
        },
    }
    groups: dict[str, object] = {
        DATASET_FILES: files(
            DATASET_FILES_MAX_COUNT,
            "JSON source files in source order; sent together with payload.dataset or not at all.",
        ),
        REVIEW_EVIDENCE: files(
            DATASET_FILES_MAX_COUNT,
            "Supporting documents; each is named by exactly one review's evidenceIndex.",
        ),
        **{
            group: files(GUIDELINE_ATTACHMENTS_MAX_COUNT, "Guideline attachments.")
            for group in ATTACHMENT_GROUPS
        },
    }
    properties.update(groups)
    return {
        "parameters": [
            {
                "name": "Idempotency-Key",
                "in": "header",
                "required": True,
                "description": "The same UUID for every send of one creation.",
                "schema": {"type": "string", "format": "uuid"},
            }
        ],
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "additionalProperties": False,
                        "properties": properties,
                        "required": ["payload"],
                    },
                    "encoding": {"payload": {"contentType": "application/json"}},
                }
            },
        },
    }


def _dataset_files(files: tuple[ReceivedFile, ...]) -> tuple[TaskCreateDatasetFile, ...]:
    return tuple(
        TaskCreateDatasetFile(
            index=file.index,
            filename=file.filename,
            stream=file.stream,
            byte_size=file.byte_size,
            sha256=file.sha256,
        )
        for file in files
    )


@asynccontextmanager
async def task_create_form(
    request: Request, *, limits: FormLimits
) -> AsyncIterator[TaskCreateForm]:
    """Read one bounded create request and close its spooled files on every exit.

    Args:
        request: The authorized request; its body has not been read.
        limits: What ``task_create_limits`` returned.

    Yields:
        The validated ``payload`` and every file, each stream at position 0.

    Raises:
        TaskCreateRequestTooLargeError: The request is over ``limits``.
        TaskCreateInvalidError: A file or the source files together are over their limit.
        fastapi.exceptions.RequestValidationError: As ``multipart_form``.
    """
    async with multipart_form(request, TaskCreateFields, limits=limits) as (fields, files):
        yield TaskCreateForm(
            fields=fields,
            attachments=guideline_attachments(files),
            dataset_files=_dataset_files(files[DATASET_FILES]),
            review_evidence=_dataset_files(files[REVIEW_EVIDENCE]),
        )
