"""The files of one creation, and what is known when it ends (system-design §一個交易).

Kept apart from ``task_create`` so that module stays within the file-size limit (B11). A
creation puts its attachments and its dataset's files into the upload storage before its
transaction starts; ``CreationFiles`` keeps or deletes all of them together afterwards.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Protocol

from anyio import to_thread
from sqlalchemy.exc import DBAPIError

from app.core.upload_storage import (
    StoredUpload,
    UploadBatch,
    UploadStorageError,
    UploadValidationError,
)
from app.modules.task.guideline_attachments import (
    GUIDELINE_ATTACHMENT_POLICY,
    upload_problem_code,
)
from app.modules.task.schemas import (
    ATTACHMENT_GROUPS,
    TaskCreateAttachment,
    TaskCreateDatasetFile,
)
from app.modules.task.task_create_rules import CreateProblem

__all__ = [
    "CreationFiles",
    "DatasetFiles",
    "RequestFiles",
    "TaskCreateOutcome",
    "commit_outcome_unknown",
    "discard_batch",
    "stage_attachments",
]


@dataclass(frozen=True)
class TaskCreateOutcome:
    """The result of a create request that succeeded.

    Attributes:
        task_id: The created task, or on a replay the task the first send created.
        replayed: Whether this was a replay that wrote nothing.
        dataset_record_count: How many records the platform counted, or ``None`` for a task
            without a dataset; on a replay, of the version the task is bound to now.
    """

    task_id: uuid.UUID
    replayed: bool
    dataset_record_count: int | None = None


def commit_outcome_unknown(exc: BaseException) -> bool:
    """Whether a failed commit may still have been applied by the database.

    Only a connection lost during the commit (or the operation being cancelled
    mid-commit) leaves the result unknown; any other error, a write conflict, a
    refused constraint or a statement timeout on a live connection, certainly did not
    commit.
    """
    if isinstance(exc, DBAPIError):
        return exc.connection_invalidated
    return not isinstance(exc, Exception)


def discard_batch(batch: UploadBatch) -> None:
    """Roll a batch back, trying once more when the first cleanup fails."""
    try:
        batch.rollback()
    except UploadStorageError:
        batch.rollback()


class DatasetFiles(Protocol):
    """What the dataset module stored for one import."""

    def retain(self) -> None:
        """Keep the files."""

    def discard(self) -> None:
        """Delete the files."""


@dataclass(frozen=True)
class RequestFiles:
    """The files of one create request, in the order sent."""

    attachments: Sequence[TaskCreateAttachment]
    sources: Sequence[TaskCreateDatasetFile] = field(default=())
    evidence: Sequence[TaskCreateDatasetFile] = field(default=())


@dataclass
class CreationFiles[D: DatasetFiles]:
    """What one creation has put into the upload storage so far; both methods block."""

    attachments: UploadBatch | None = None
    dataset: D | None = None

    def discard(self) -> None:
        """Delete all of it, whatever fails on the way.

        Raises:
            UploadStorageError: Some files are still there after a second try.
        """
        try:
            if self.attachments is not None:
                discard_batch(self.attachments)
        finally:
            if self.dataset is not None:
                self.dataset.discard()

    def retain(self) -> None:
        """Keep all of it, once the commit is confirmed."""
        if self.attachments is not None:
            self.attachments.retain()
        if self.dataset is not None:
            self.dataset.retain()


async def stage_attachments(
    batch: UploadBatch, attachments: Sequence[TaskCreateAttachment]
) -> tuple[dict[str, list[StoredUpload]], list[CreateProblem]]:
    """Stage every attachment; collect the content problems instead of stopping.

    Raises:
        UploadStorageError: An attachment could not be stored.
    """
    stored: dict[str, list[StoredUpload]] = {group: [] for group in ATTACHMENT_GROUPS}
    problems: list[CreateProblem] = []
    for file in attachments:
        try:
            saved = await to_thread.run_sync(
                batch.stage, file.stream, file.filename, GUIDELINE_ATTACHMENT_POLICY
            )
        except UploadValidationError as error:
            problems.append(CreateProblem((file.group, file.index), upload_problem_code(error)))
            continue
        stored[file.group].append(saved)
    return stored, problems
