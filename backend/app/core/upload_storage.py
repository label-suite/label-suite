"""Private local storage for files accepted by authorized business services."""

from __future__ import annotations

import errno
import io
import os
import re
from collections.abc import Buffer, Callable, Mapping
from dataclasses import dataclass
from enum import Enum, auto
from pathlib import Path, PurePath
from threading import Lock
from types import MappingProxyType
from typing import BinaryIO, cast
from uuid import uuid4

from app.core.upload_paths import (
    BATCH_NAME,
    DEVICE_NAME,
    OBJECT_KEY,
    PUBLISHED_DIRECTORY,
    SEGMENT,
    STAGED_DIRECTORY,
    UnsafeUploadPath,
    check_upload_directories,
    open_upload_file,
    prune_empty_batch,
    remove_upload_batch,
    upload_file_identity,
)

_CHUNK_SIZE = 64 * 1024
_EXTENSION = re.compile(r"\.[a-z0-9]+")
_MEDIA_TYPE = re.compile(r"[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*")


class _UploadError(Exception):
    """Internal base for publicly safe error reasons."""

    def __init__(self, reason: str) -> None:
        self.reason = reason
        super().__init__(reason)


class UploadValidationError(_UploadError):
    """The file, scope or policy violates a supplied validation rule."""


class UploadNotFoundError(_UploadError):
    """No regular private file is available at the supplied reference."""


class UploadStorageError(_UploadError):
    """The storage operation failed or the batch state forbids it."""


class UploadDeleteOutcome(Enum):
    """Describe the confirmed result of one precise object deletion."""

    DELETED = auto()
    NOT_FOUND = auto()


@dataclass(frozen=True)
class UploadScope:
    """Identify an already authorized resource without accepting a filesystem path.

    Args:
        namespace: Canonical lower-case namespace chosen by the service.
        owner_key: Canonical lower-case key for the resource in that namespace.

    Raises:
        UploadValidationError: A segment is empty, aliased or not canonical.
    """

    namespace: str
    owner_key: str

    def __post_init__(self) -> None:
        """Reject noncanonical segments before the store constructs a path."""
        if any(
            not SEGMENT.fullmatch(part) or DEVICE_NAME.fullmatch(part)
            for part in (self.namespace, self.owner_key)
        ):
            raise UploadValidationError("invalid_scope")


@dataclass(frozen=True)
class UploadPolicy:
    """Describe the application-controlled format, size and content rules.

    Args:
        max_bytes: Positive maximum size of one file measured by the store.
        media_types_by_extension: Lower-case extensions and permitted media types.
        validate_content: Server-side check over a read-only, bounded stream.

    Raises:
        UploadValidationError: The limit, mappings or validator are invalid.
    """

    max_bytes: int
    media_types_by_extension: Mapping[str, str]
    validate_content: Callable[[BinaryIO, str], bool]

    def __post_init__(self) -> None:
        """Validate configuration and freeze a copy of the type mapping."""
        formats = dict(self.media_types_by_extension)
        if (
            isinstance(self.max_bytes, bool)
            or not isinstance(self.max_bytes, int)
            or self.max_bytes <= 0
            or not formats
            or not callable(self.validate_content)
            or any(
                not _EXTENSION.fullmatch(suffix) or not _MEDIA_TYPE.fullmatch(media_type)
                for suffix, media_type in formats.items()
            )
        ):
            raise UploadValidationError("invalid_policy")
        object.__setattr__(self, "media_types_by_extension", MappingProxyType(formats))


@dataclass(frozen=True)
class StoredUpload:
    """Keep the validated metadata alongside the service's business reference.

    Args:
        object_key: Opaque identifier unique to the staged file.
        filename: The original filename, validated for use as metadata.
        media_type: Type selected by policy and accepted by the validator.
        byte_size: Measured number of bytes written.
    """

    object_key: str
    filename: str
    media_type: str
    byte_size: int


def validate_upload_filename(filename: str) -> str:
    """Validate an original filename without changing the name on success.

    Args:
        filename: A display name supplied with the file, without a path.

    Returns:
        The original name to be used only as metadata.

    Raises:
        UploadValidationError: The name is empty, unsafe or represents a path.
    """
    if (
        not filename.strip()
        or filename in {".", ".."}
        or not filename.isprintable()
        or any(character in filename for character in '\\/:<>"|?*')
    ):
        raise UploadValidationError("invalid_filename")
    return filename


class _ValidationReader(io.RawIOBase):
    def __init__(self, source: BinaryIO) -> None:
        super().__init__()
        self._source = source

    @staticmethod
    def _bound(size: int) -> int:
        if not 0 <= size <= _CHUNK_SIZE:
            raise io.UnsupportedOperation("validation reads must be bounded")
        return size

    def read(self, size: int = -1, /) -> bytes:
        return self._source.read(self._bound(size))

    def readline(self, size: int | None = -1, /) -> bytes:
        return self._source.readline(self._bound(-1 if size is None else size))

    def readinto(self, buffer: Buffer, /) -> int:
        with memoryview(buffer).cast("B") as destination:
            contents = self.read(destination.nbytes)
            destination[: len(contents)] = contents
            return len(contents)

    def readall(self) -> bytes:
        raise io.UnsupportedOperation("validation reads must be bounded")

    def readlines(self, hint: int | None = -1, /) -> list[bytes]:
        raise io.UnsupportedOperation("validation reads must be bounded")

    def write(self, buffer: Buffer, /) -> int:
        raise io.UnsupportedOperation("validation stream is read-only")

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def seek(self, offset: int, whence: int = os.SEEK_SET, /) -> int:
        return self._source.seek(offset, whence)

    def tell(self) -> int:
        return self._source.tell()


def _copy_upload(content: BinaryIO, target: BinaryIO, maximum: int) -> int:
    size = 0
    while chunk := content.read(requested := min(_CHUNK_SIZE, maximum - size + 1)):
        size += len(chunk)
        if size > maximum:
            raise UploadValidationError("file_too_large")
        if len(chunk) > requested or target.write(chunk) != len(chunk):
            raise UploadStorageError("stage_failed")
    return size


def _validate_content(stream: BinaryIO, media_type: str, policy: UploadPolicy) -> None:
    try:
        stream.flush()
        stream.seek(0)
        with _ValidationReader(stream) as reader:
            accepted = policy.validate_content(cast(BinaryIO, reader), media_type)
    except Exception:
        raise UploadStorageError("validation_failed") from None
    if accepted is not True:
        raise UploadValidationError("unsupported_media_type")


class _BatchState(Enum):
    STAGING = auto()
    PUBLISHED = auto()
    RETAINED = auto()
    ROLLED_BACK = auto()


class UploadBatch:
    """A private batch owned by one service operation.

    Args:
        root: Storage root already validated when the batch was created.
        directory: Exclusively created directory for this batch.
    """

    def __init__(self, root: Path, directory: Path) -> None:
        self._root = root
        self._directory = directory
        self._staging = directory / STAGED_DIRECTORY
        self._published = directory / PUBLISHED_DIRECTORY
        self._state = _BatchState.STAGING
        self._lock = Lock()
        self._files: dict[str, tuple[int, int, int, int]] = {}
        self._cleanup_failed = False

    def stage(self, content: BinaryIO, filename: str, policy: UploadPolicy) -> StoredUpload:
        """Read, validate and privately stage one file without closing the input.

        Args:
            content: Binary stream, authorized for this store by the caller.
            filename: Original display name, treated only as metadata.
            policy: The caller's limit, type mapping and content validator.

        Returns:
            Metadata and a reference for a successful staged file.

        Raises:
            UploadValidationError: The file violates the policy.
            UploadStorageError: The file cannot be staged or cleaned up safely.
        """
        name = validate_upload_filename(filename)
        media_type = policy.media_types_by_extension.get(PurePath(name).suffix.lower())
        if media_type is None:
            raise UploadValidationError("unsupported_media_type")
        with self._lock:
            return self._stage(content, name, media_type, policy)

    def _stage(
        self, content: BinaryIO, filename: str, media_type: str, policy: UploadPolicy
    ) -> StoredUpload:
        if self._state is not _BatchState.STAGING or self._cleanup_failed:
            raise UploadStorageError("batch_not_staging")
        path = self._staging / uuid4().hex
        try:
            check_upload_directories(self._root, self._staging)
            target = open_upload_file(path, create=True)
        except OSError:
            raise UploadStorageError("stage_failed") from None
        try:
            with target:
                size = _copy_upload(content, target, policy.max_bytes)
                _validate_content(target, media_type, policy)
                identity = upload_file_identity(os.fstat(target.fileno()))
        except Exception as error:
            self._discard_file(path)
            if isinstance(error, UploadValidationError | UploadStorageError):
                raise
            raise UploadStorageError("stage_failed") from None
        self._files[path.name] = identity
        return StoredUpload(f"{self._directory.name}-{path.name}", filename, media_type, size)

    def _discard_file(self, path: Path) -> None:
        try:
            check_upload_directories(self._root, self._staging)
            path.unlink(missing_ok=True)
        except OSError:
            self._cleanup_failed = True
            raise UploadStorageError("stage_cleanup_failed") from None

    def publish(self) -> None:
        """Atomically make one validated batch available for business references.

        Raises:
            UploadStorageError: The source, destination or batch state is unsafe.
        """
        with self._lock:
            if self._state is not _BatchState.STAGING or self._cleanup_failed:
                raise UploadStorageError("batch_not_staging")
            try:
                check_upload_directories(self._root, self._staging)
                if os.path.lexists(self._published):
                    raise UnsafeUploadPath
                identities = {
                    path.name: upload_file_identity(path.lstat())
                    for path in self._staging.iterdir()
                }
                if self._files != identities:
                    raise UnsafeUploadPath
                self._staging.rename(self._published)
            except OSError:
                raise UploadStorageError("publish_failed") from None
            self._state = _BatchState.PUBLISHED

    def retain(self) -> None:
        """Protect this batch after the service confirms its transaction committed.

        Raises:
            UploadStorageError: The batch has not been published.
        """
        with self._lock:
            if self._state not in {_BatchState.PUBLISHED, _BatchState.RETAINED}:
                raise UploadStorageError("batch_not_published")
            self._state = _BatchState.RETAINED

    def rollback(self) -> None:
        """Clean up this batch after the service confirms it did not commit.

        Raises:
            UploadStorageError: Cleanup failed. The caller can retry on this batch.
        """
        with self._lock:
            if self._state in {_BatchState.RETAINED, _BatchState.ROLLED_BACK}:
                return
            try:
                check_upload_directories(self._root, self._directory.parent)
                remove_upload_batch(self._root, self._directory)
            except OSError:
                raise UploadStorageError("rollback_failed") from None
            self._state = _BatchState.ROLLED_BACK


class UploadStorage:
    """Keep file objects under a private root accessible to the backend service.

    Args:
        root: The configured storage root. Construction performs no writes.
    """

    def __init__(self, root: Path) -> None:
        self._root = Path(os.path.abspath(root))

    def begin(self, scope: UploadScope) -> UploadBatch:
        """Exclusively create an empty, private batch under an authorized owner.

        Args:
            scope: The scope derived by the caller from its authorized resource.

        Returns:
            The batch handle for the service to stage and finish this operation.

        Raises:
            UploadStorageError: Storage is inaccessible or the new batch cannot be created.
        """
        owner = self._root / scope.namespace / scope.owner_key
        path = owner / uuid4().hex
        try:
            check_upload_directories(self._root, owner, create=True)
            path.mkdir(mode=0o700)
            try:
                (path / STAGED_DIRECTORY).mkdir(mode=0o700)
            except OSError:
                path.rmdir()
                raise
        except OSError:
            raise UploadStorageError("begin_failed") from None
        return UploadBatch(self._root, path)

    def open(self, scope: UploadScope, object_key: str) -> BinaryIO:
        """Open a file through a confirmed business reference for the same scope.

        Args:
            scope: The scope derived by the caller from its authorized resource.
            object_key: The stored key from the caller's confirmed business reference.

        Returns:
            A binary stream that the caller must close.

        Raises:
            UploadNotFoundError: The reference, scope or location is unavailable.
            UploadStorageError: A safe file cannot be opened due to storage failure.
        """
        match = OBJECT_KEY.fullmatch(object_key)
        if match is None:
            raise UploadNotFoundError("upload_not_found")
        batch, filename = match.groups()
        folder = self._root / scope.namespace / scope.owner_key / batch / PUBLISHED_DIRECTORY
        try:
            check_upload_directories(self._root, folder)
            return open_upload_file(folder / filename)
        except (FileNotFoundError, NotADirectoryError, UnsafeUploadPath):
            raise UploadNotFoundError("upload_not_found") from None
        except OSError as error:
            if error.errno == errno.ELOOP:
                raise UploadNotFoundError("upload_not_found") from None
            raise UploadStorageError("open_failed") from None

    def delete(self, scope: UploadScope, object_key: str) -> UploadDeleteOutcome:
        """Delete one exact object from an already authorized private scope.

        Args:
            scope: The scope derived from the committed candidate's account.
            object_key: The complete opaque key stored in that candidate.

        Returns:
            ``DELETED`` when the file was removed, or ``NOT_FOUND`` when only the
            target batch or file was already absent.

        Raises:
            UploadStorageError: The key, a path or the deletion result is unsafe or unknown.
        """
        match = OBJECT_KEY.fullmatch(object_key)
        if match is None:
            raise UploadStorageError("delete_failed")
        batch_name, filename = match.groups()
        owner = self._root / scope.namespace / scope.owner_key
        batch = owner / batch_name
        published = batch / PUBLISHED_DIRECTORY
        path = published / filename
        try:
            check_upload_directories(self._root, owner)
            try:
                check_upload_directories(self._root, batch)
            except FileNotFoundError:
                if os.path.lexists(batch):
                    raise UnsafeUploadPath from None
                return UploadDeleteOutcome.NOT_FOUND
            check_upload_directories(self._root, published)
            try:
                upload_file_identity(path.lstat())
            except FileNotFoundError:
                if os.path.lexists(path):
                    raise UnsafeUploadPath from None
                prune_empty_batch(published, batch)
                return UploadDeleteOutcome.NOT_FOUND
            path.unlink()
            prune_empty_batch(published, batch)
        except OSError:
            raise UploadStorageError("delete_failed") from None
        return UploadDeleteOutcome.DELETED

    def delete_batch(self, scope: UploadScope, batch: str) -> UploadDeleteOutcome:
        """Delete one whole batch, published or not, that nothing refers to any more.

        Args:
            scope: The scope the batch was created in.
            batch: The batch identifier, the part of an object key before the hyphen.

        Returns:
            ``DELETED``, or ``NOT_FOUND`` when it was already gone; repeating is safe.

        Raises:
            UploadValidationError: ``batch`` is not a batch identifier.
            UploadStorageError: The location is unsafe or the removal failed.
        """
        if not BATCH_NAME.fullmatch(batch):
            raise UploadValidationError("invalid_batch")
        directory = self._root / scope.namespace / scope.owner_key / batch
        try:
            removed = remove_upload_batch(self._root, directory)
        except OSError:
            raise UploadStorageError("delete_failed") from None
        return UploadDeleteOutcome.DELETED if removed else UploadDeleteOutcome.NOT_FOUND
