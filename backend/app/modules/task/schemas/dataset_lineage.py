"""Dataset lineage schemas of the task module (api-contract §getTaskDatasetLineage).

An explicit allowlist (security-agent-rules S4): the identity of the version the task is bound
to and of its source files. No size, classification, protected column or their number, review,
supporting document, salt, storage reference, creator, or count of the test set or of missing
answers is part of it (Hard Rule 6).
"""

import uuid
from typing import Literal

from app.core.schemas import ResponseModel, Timestamp

__all__ = ["TaskDatasetLineageData", "TaskDatasetSourceData", "TaskDatasetVersionData"]


class TaskDatasetSourceData(ResponseModel):
    """One source file.

    Attributes:
        ordinal: Its source order, from 1.
        name: Its file name.
        digest: A digest under the platform's key and a random salt; not the file's SHA-256,
            and another one even for the same file sent again.
        record_path: Where the records are in it: ``$`` or an RFC 6901 pointer.
        preprocessing_version: The version of the platform's reading rules.
        item_count: How many records were taken from it; may be 0.
    """

    ordinal: int
    name: str
    digest: str
    record_path: str
    preprocessing_version: str
    item_count: int


class TaskDatasetVersionData(ResponseModel):
    """The dataset version a task is bound to.

    Attributes:
        dataset_id: The dataset.
        version_id: The version.
        version_no: Its number within the dataset, from 1.
        parent_version_no: The number of the version it was made from, or ``None``.
        state: A task is only ever bound to a sealed version.
        digest: A digest of the whole version, made like a source's; two versions of the same
            content differ, so it cannot be used to compare them.
        created_at: When the version was created (UTC).
        sealed_at: When it was sealed (UTC).
        item_count: How many records it holds.
        sources: Its source files in source order, at most 10.
    """

    dataset_id: uuid.UUID
    version_id: uuid.UUID
    version_no: int
    parent_version_no: int | None
    state: Literal["sealed"]
    digest: str
    created_at: Timestamp
    sealed_at: Timestamp
    item_count: int
    sources: list[TaskDatasetSourceData]


class TaskDatasetLineageData(ResponseModel):
    """Where the task's data came from.

    Attributes:
        version: The version the task is bound to now, or ``None`` without a dataset.
    """

    version: TaskDatasetVersionData | None
