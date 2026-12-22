"""The multipart request of ``updateTaskDataset`` (router helper; #1200 api-contract.md).

One ``payload``, the new source files and the supporting documents of their reviews; the
parts are those of ``createTask`` (``creation_form``). The ``datasetFiles`` follow the kept
source files in the order sent, and a save that only removes files sends none.
"""

from app.modules.task.creation_form import (
    file_part_schema,
    multipart_body_schema,
    review_evidence_schema,
)
from app.modules.task.creation_options import DATASET_FILES_MAX_COUNT
from app.modules.task.schemas import DATASET_FILES, REVIEW_EVIDENCE, TaskDatasetUpdateFields

__all__ = ["task_dataset_multipart_schema"]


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
