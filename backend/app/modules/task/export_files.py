"""The files of the exports: writing one, proving it is still the same, and deleting it.

Each export is one batch with one file in the private storage, below ``task-export`` and the
task. The size and the digest are worked out while the bytes go by, so a file of any size needs
the memory of one block (export-files design D3, D4). Nothing here knows the database or reads
what a file says, and every method blocks: the API calls them in a thread.
"""

import hashlib
import os
import uuid
from collections.abc import Iterable, Iterator
from contextlib import suppress
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO, cast

from app.core.upload_health import check_available
from app.core.upload_storage import (
    UploadBatch,
    UploadDeleteOutcome,
    UploadNotFoundError,
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)

__all__ = [
    "EXPORT_NAMESPACE",
    "MAX_EXPORT_BYTES",
    "ExportFileDamagedError",
    "ExportFileNotStoredError",
    "ExportFileStore",
    "ExportTooLargeError",
    "WrittenExport",
    "discard_export",
    "export_scope",
]

EXPORT_NAMESPACE = "task-export"
"""Where the storage keeps the exports; below it each task has its own directory."""

MAX_EXPORT_BYTES = 1024 * 1024 * 1024
"""The largest file, 1 GB; a file of exactly this size is allowed."""

_BLOCK = 256 * 1024
_NO_TASK = uuid.UUID(int=0)
"""Has no directory, so asking about it is asking about the root and the namespace."""


class ExportTooLargeError(Exception):
    """The content did not fit the limit; nothing of it was kept."""


class ExportFileNotStoredError(Exception):
    """The storage could not take the file; never an exception of the producer's own."""


class ExportFileDamagedError(Exception):
    """The storage works, but the file is gone or is not the one that was stored."""


@dataclass(frozen=True)
class WrittenExport:
    """A file that is stored and that no record refers to yet.

    Attributes:
        ref: Its key in the storage; it must not leave the platform or be logged.
        sha256: The hex digest of its bytes.
        size: Its size in bytes.
        batch: The batch it is in, to be retained once a record refers to it.
    """

    ref: str = field(repr=False)
    sha256: str = field(repr=False)
    size: int
    batch: UploadBatch = field(repr=False, compare=False)


def export_scope(task_id: uuid.UUID) -> UploadScope:
    """Return where the exports of a task are kept."""
    return UploadScope(EXPORT_NAMESPACE, task_id.hex)


def _discard(batch: UploadBatch) -> None:
    """Delete a batch, trying twice; what stays is left to the daily clean-up."""
    with suppress(UploadStorageError):
        try:
            batch.rollback()
        except UploadStorageError:
            batch.rollback()


def discard_export(file: WrittenExport) -> None:
    """Delete a file that no record will refer to; a fault is left to the daily clean-up."""
    _discard(file.batch)


class _Content:
    """The producer's chunks as a stream that counts, digests and remembers their failure."""

    def __init__(self, chunks: Iterable[bytes]) -> None:
        self._chunks: Iterator[bytes] | None = None
        self._source = chunks
        self._rest = memoryview(b"")
        self.digest = hashlib.sha256()
        self.failure: Exception | None = None

    def read(self, size: int) -> bytes:
        """Return up to ``size`` bytes, and none only at the end: empty chunks are skipped."""
        while not self._rest:
            try:
                if self._chunks is None:
                    self._chunks = iter(self._source)
                self._rest = memoryview(next(self._chunks))
            except StopIteration:
                return b""
            except Exception as error:
                self.failure = error
                raise
        block = bytes(self._rest[:size])
        self._rest = self._rest[size:]
        self.digest.update(block)
        return block


class ExportFileStore:
    """Writes, verifies and deletes the files of the exports.

    Args:
        root: The root of the private storage.
        storage: The storage at that root; one is made when omitted.
        max_bytes: The largest file; tests give a small one.
    """

    def __init__(
        self,
        root: Path,
        *,
        storage: UploadStorage | None = None,
        max_bytes: int = MAX_EXPORT_BYTES,
    ) -> None:
        self._root = root
        self._storage = UploadStorage(root) if storage is None else storage
        self._policy = UploadPolicy(
            max_bytes=max_bytes,
            media_types_by_extension={".json": "application/json"},
            validate_content=lambda _stream, _media_type: True,
        )

    @property
    def root(self) -> Path:
        """Where the storage is."""
        return self._root

    def check_available(self) -> None:
        """Return when the storage can be used; nothing is said about any single file.

        Raises:
            UploadStorageError: It cannot be used.
        """
        check_available(self._root, export_scope(_NO_TASK))

    def write(self, task_id: uuid.UUID, file_name: str, chunks: Iterable[bytes]) -> WrittenExport:
        """Store the chunks as one file; whatever goes wrong, nothing of it stays.

        Args:
            task_id: The task the export is of.
            file_name: A name ``check_file_name`` accepts.
            chunks: The bytes; read once, to the end or until the limit is passed.

        Returns:
            The stored file. The caller retains its batch or discards it.

        Raises:
            ExportTooLargeError: The chunks hold more than the limit.
            ExportFileNotStoredError: The storage could not take the file.
            BaseException: Whatever ``chunks`` raised, the same object.
        """
        content = _Content(chunks)
        try:
            batch = self._storage.begin(export_scope(task_id))
        except UploadStorageError:
            raise ExportFileNotStoredError from None
        try:
            stored = batch.stage(cast(BinaryIO, content), file_name, self._policy)
            batch.publish()
        except BaseException as error:
            _discard(batch)
            if content.failure is not None:
                raise content.failure from None
            if isinstance(error, UploadValidationError) and error.reason == "file_too_large":
                raise ExportTooLargeError from None
            if isinstance(error, UploadStorageError):
                raise ExportFileNotStoredError from None
            raise
        return WrittenExport(stored.object_key, content.digest.hexdigest(), stored.byte_size, batch)

    def open_verified(self, task_id: uuid.UUID, ref: str, sha256: str, size: int) -> BinaryIO:
        """Open a file and read all of it once to prove that it is the one that was stored.

        Args:
            task_id: The task the export is of.
            ref: Its key.
            sha256: The hex digest it was stored with.
            size: The size it was stored with.

        Returns:
            The same open file, at its beginning; the caller closes it. It stays readable when
            the file is deleted meanwhile.

        Raises:
            ExportFileDamagedError: The file is gone or differs.
            UploadStorageError: The storage cannot be used or a read failed; that says nothing
                about the file.
        """
        scope = export_scope(task_id)
        try:
            stream = self._storage.open(scope, ref)
        except UploadNotFoundError:
            check_available(self._root, scope)
            raise ExportFileDamagedError from None
        try:
            if os.fstat(stream.fileno()).st_size != size or self._digest(stream) != sha256:
                raise ExportFileDamagedError
            stream.seek(0)
        except OSError:
            stream.close()
            raise UploadStorageError("read_failed") from None
        except BaseException:
            stream.close()
            raise
        return stream

    @staticmethod
    def _digest(stream: BinaryIO) -> str:
        digest = hashlib.sha256()
        while block := stream.read(_BLOCK):
            digest.update(block)
        return digest.hexdigest()

    def delete(self, task_id: uuid.UUID, ref: str) -> None:
        """Delete the file of an export; one that is gone already counts as deleted.

        Raises:
            UploadStorageError: It could not be deleted, or the storage cannot be used, which
                looks the same as a file that is gone.
        """
        scope = export_scope(task_id)
        if self._storage.delete_batch(scope, ref.partition("-")[0]) is not (
            UploadDeleteOutcome.DELETED
        ):
            check_available(self._root, scope)
