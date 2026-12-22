"""Where the files of an import are kept: two private upload namespaces, one owner per dataset.

No endpoint opens either. ``StoredFiles`` belongs to one import: the caller keeps it after its
transaction is confirmed, or discards it once it is certain that nothing refers to it.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field

from app.core.upload_storage import (
    StoredUpload,
    UploadBatch,
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)
from app.modules.dataset.classification import DatasetProblem, DatasetProblemCode
from app.modules.dataset.errors import DatasetImportRefusedError
from app.modules.dataset.import_plan import SOURCE_EXTENSION, UploadedFile
from app.modules.dataset.reading_rules import MAX_FILE_BYTES

__all__ = [
    "REVIEW_NAMESPACE",
    "SOURCE_NAMESPACE",
    "StoredFiles",
    "review_scope",
    "source_scope",
    "store_files",
]

SOURCE_NAMESPACE = "dataset-source"
"""The upload-storage namespace of source files, which hold answers."""
REVIEW_NAMESPACE = "dataset-review"
"""The upload-storage namespace of the reviews' supporting documents."""

_SOURCE_POLICY = UploadPolicy(
    max_bytes=MAX_FILE_BYTES,
    media_types_by_extension={SOURCE_EXTENSION: "application/json"},
    # The reader has read the whole file by now; the storage has nothing left to check.
    validate_content=lambda _stream, _media_type: True,
)


def source_scope(dataset_id: uuid.UUID) -> UploadScope:
    """Return the storage scope of a dataset's source files."""
    return UploadScope(SOURCE_NAMESPACE, dataset_id.hex)


def review_scope(dataset_id: uuid.UUID) -> UploadScope:
    """Return the storage scope of a dataset's supporting documents."""
    return UploadScope(REVIEW_NAMESPACE, dataset_id.hex)


@dataclass(frozen=True)
class StoredFiles:
    """The stored files of one import; every method blocks.

    Attributes:
        sources: The source files, in source order.
        evidence: The supporting documents, in the order they were received.
    """

    sources: tuple[StoredUpload, ...] = field(repr=False)
    evidence: tuple[StoredUpload, ...] = field(repr=False)
    batches: tuple[UploadBatch, ...] = field(repr=False)

    def retain(self) -> None:
        """Keep the files; call it once the transaction that refers to them is confirmed."""
        for batch in self.batches:
            batch.retain()

    def discard(self) -> None:
        """Delete the files; call it only when the transaction certainly did not happen.

        Raises:
            UploadStorageError: Some files are still there after a second try. The daily
                sweep deletes them.
        """
        _discard(self.batches)


def _discard(batches: Sequence[UploadBatch]) -> None:
    failed = False
    for batch in batches:
        try:
            batch.rollback()
        except UploadStorageError:
            try:
                batch.rollback()
            except UploadStorageError:
                failed = True
    if failed:
        raise UploadStorageError("rollback_failed")


def _stage_evidence(
    batch: UploadBatch, evidence: Sequence[UploadedFile], policy: UploadPolicy
) -> list[StoredUpload]:
    stored: list[StoredUpload] = []
    problems: list[DatasetProblem] = []
    for index, file in enumerate(evidence):
        file.stream.seek(0)
        try:
            stored.append(batch.stage(file.stream, file.filename, policy))
        except UploadValidationError as error:
            code: DatasetProblemCode = (
                "too_large" if error.reason == "file_too_large" else "unsupported_format"
            )
            problems.append(DatasetProblem(("evidence", index), code))
    if problems:
        raise DatasetImportRefusedError(problems)
    return stored


def store_files(
    storage: UploadStorage,
    dataset_id: uuid.UUID,
    sources: Sequence[UploadedFile],
    evidence: Sequence[UploadedFile],
    evidence_policy: UploadPolicy,
) -> StoredFiles:
    """Copy an import's files into the private storage and publish them.

    Args:
        storage: The upload storage.
        dataset_id: The dataset they belong to.
        sources: The source files.
        evidence: The supporting documents.
        evidence_policy: What a supporting document may be; the caller's own rule.

    Returns:
        The published files, not yet retained.

    Raises:
        DatasetImportRefusedError: A supporting document's content does not match its type;
            nothing is kept.
        UploadStorageError: The storage failed; nothing is kept if the cleanup worked.
    """
    batches: list[UploadBatch] = []
    try:
        batches.append(storage.begin(source_scope(dataset_id)))
        stored: list[StoredUpload] = []
        for file in sources:
            file.stream.seek(0)
            stored.append(batches[0].stage(file.stream, file.filename, _SOURCE_POLICY))
        documents: list[StoredUpload] = []
        if evidence:
            batches.append(storage.begin(review_scope(dataset_id)))
            documents = _stage_evidence(batches[1], evidence, evidence_policy)
        for batch in batches:
            batch.publish()
    except BaseException:
        _discard(batches)
        raise
    return StoredFiles(tuple(stored), tuple(documents), tuple(batches))
