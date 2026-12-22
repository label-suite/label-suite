"""Bounded, ordered listing of one private upload namespace: published objects, or old batches.

Kept apart from ``upload_storage`` so that module stays within the file-size limit;
both share the canonical naming rules in ``upload_paths``. Listing never writes.
"""

from __future__ import annotations

import heapq
import os
from collections.abc import Callable, Iterator
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from app.core.upload_paths import (
    DEVICE_NAME,
    OBJECT_KEY,
    PUBLISHED_DIRECTORY,
    SEGMENT,
    STAGED_DIRECTORY,
    UnsafeUploadPath,
    check_upload_directories,
    upload_file_identity,
)
from app.core.upload_storage import UploadStorageError, UploadValidationError

__all__ = [
    "MAX_ENTRY_BUDGET",
    "MAX_LIST_LIMIT",
    "ScanDirectory",
    "StaleUploadBatch",
    "StaleUploadBatchPage",
    "StoredUploadObject",
    "UploadListCursor",
    "UploadListPage",
    "UploadListing",
    "UploadNamespace",
]

MAX_LIST_LIMIT = 1000
MAX_ENTRY_BUDGET = 200_000
_NAME_END = "f" * 32
_OWNER_END = f"{_NAME_END}-{_NAME_END}"

ScanDirectory = Callable[[Path], AbstractContextManager[Iterator[os.DirEntry[str]]]]
"""Open one directory's entries; the only place listing reads directory entries."""


def _is_segment(name: str) -> bool:
    return bool(SEGMENT.fullmatch(name)) and not DEVICE_NAME.fullmatch(name)


def _is_name(name: str) -> bool:
    return OBJECT_KEY.fullmatch(f"{name}-{_NAME_END}") is not None


@dataclass(frozen=True)
class UploadNamespace:
    """A canonical namespace directory chosen by the calling service.

    Raises:
        UploadValidationError: The name is not one canonical lower-case segment.
    """

    name: str

    def __post_init__(self) -> None:
        """Reject aliased or path-like names before any path is built."""
        if not _is_segment(self.name):
            raise UploadValidationError("invalid_namespace")


@dataclass(frozen=True, order=True)
class UploadListCursor:
    """A listing position: an object, or a batch or owner end boundary.

    Positions order by owner key, then object key. ``batch_end`` and ``owner_end``
    build boundary positions that sort after everything in that batch or owner and
    before anything that follows it.

    Raises:
        UploadValidationError: The owner or object key is not canonical.
    """

    owner_key: str
    object_key: str

    def __post_init__(self) -> None:
        """Reject positions that no canonical object or boundary could have."""
        if not _is_segment(self.owner_key) or not OBJECT_KEY.fullmatch(self.object_key):
            raise UploadValidationError("invalid_cursor")

    @classmethod
    def batch_end(cls, owner_key: str, batch: str) -> UploadListCursor:
        """Return the position after every object of one batch."""
        return cls(owner_key, f"{batch}-{_NAME_END}")

    @classmethod
    def owner_end(cls, owner_key: str) -> UploadListCursor:
        """Return the position after every object of one owner."""
        return cls(owner_key, _OWNER_END)


@dataclass(frozen=True, order=True)
class StoredUploadObject:
    """One published object: only its owner key and opaque object key."""

    owner_key: str
    object_key: str


@dataclass(frozen=True)
class UploadListPage:
    """One listing result.

    Attributes:
        items: Published objects in position order, at most the requested limit.
        resume_after: Where the next call starts: the last item when the page is full,
            the furthest completely read position when the budget ran out, or ``None``
            when complete or when no position could be completed.
        complete: No object follows ``items``.
        exhausted: The entry budget ran out before the page filled.
    """

    items: tuple[StoredUploadObject, ...]
    resume_after: UploadListCursor | None
    complete: bool
    exhausted: bool


@dataclass(frozen=True)
class StaleUploadBatch:
    """One batch nobody changed since the cutoff, published or not; no path and no file name.

    Attributes:
        owner_key: The owner the batch belongs to.
        batch: The batch identifier, the part of its object keys before the hyphen.
        last_modified: The latest change of the batch directory or a directory in it (UTC).
    """

    owner_key: str
    batch: str
    last_modified: datetime


@dataclass(frozen=True)
class StaleUploadBatchPage:
    """One result of listing stale batches; the fields mean what they do in ``UploadListPage``."""

    items: tuple[StaleUploadBatch, ...]
    resume_after: UploadListCursor | None
    complete: bool
    exhausted: bool


class _Exhausted(Exception):
    pass


class _Full(Exception):
    pass


class _Walk:
    """State of one ``list_page`` call; every directory is read whole before use."""

    def __init__(
        self,
        root: Path,
        scan: ScanDirectory,
        start: UploadListCursor | None,
        limit: int,
        budget: int,
    ) -> None:
        self.root = root
        self.scan = scan
        self.position = start
        self.limit = limit
        self.budget = budget
        self.used = 0
        self.items: list[StoredUploadObject] = []
        self.resume: UploadListCursor | None = None

    def after(self, position: UploadListCursor) -> bool:
        return self.position is None or position > self.position

    def advance(self, position: UploadListCursor) -> None:
        self.position = self.resume = position

    def read(
        self,
        directory: Path,
        valid: Callable[[str], bool],
        wanted: Callable[[str], bool],
        keep: int,
    ) -> tuple[list[str], bool]:
        """Read a whole directory and keep its smallest ``keep`` wanted names."""
        with self.scan(directory) as entries:
            smallest = heapq.nsmallest(keep + 1, self._names(entries, valid, wanted))
        return smallest[:keep], len(smallest) > keep

    def _names(
        self,
        entries: Iterator[os.DirEntry[str]],
        valid: Callable[[str], bool],
        wanted: Callable[[str], bool],
    ) -> Iterator[str]:
        iterator = iter(entries)
        while True:
            if self.used >= self.budget:
                raise _Exhausted
            entry = next(iterator, None)
            if entry is None:
                return
            self.used += 1
            if not valid(entry.name):
                raise UnsafeUploadPath
            if wanted(entry.name):
                yield entry.name

    def namespace(self, directory: Path) -> None:
        more = True
        while more:
            owners, more = self.read(
                directory,
                _is_segment,
                lambda owner: self.after(UploadListCursor.owner_end(owner)),
                self.limit,
            )
            for owner in owners:
                self.owner(directory / owner, owner)
                self.advance(UploadListCursor.owner_end(owner))

    def owner(self, directory: Path, owner: str) -> None:
        check_upload_directories(self.root, directory)
        more = True
        while more:
            batches, more = self.read(
                directory,
                _is_name,
                lambda batch: self.after(UploadListCursor.batch_end(owner, batch)),
                self.limit,
            )
            for batch in batches:
                self.batch(directory / batch, owner, batch)
                self.advance(UploadListCursor.batch_end(owner, batch))

    def batch(self, directory: Path, owner: str, batch: str) -> None:
        check_upload_directories(self.root, directory)
        names, _ = self.read(
            directory,
            lambda name: name in {STAGED_DIRECTORY, PUBLISHED_DIRECTORY},
            lambda _: True,
            2,
        )
        if STAGED_DIRECTORY in names:
            # Never read: only its type and private access are checked.
            check_upload_directories(self.root, directory / STAGED_DIRECTORY)
        if PUBLISHED_DIRECTORY not in names:
            return
        objects = directory / PUBLISHED_DIRECTORY
        check_upload_directories(self.root, objects)
        files, _ = self.read(
            objects,
            _is_name,
            lambda file: self.after(UploadListCursor(owner, f"{batch}-{file}")),
            self.limit - len(self.items),
        )
        for file in files:
            upload_file_identity((objects / file).lstat())
            self.items.append(StoredUploadObject(owner, f"{batch}-{file}"))
            self.advance(UploadListCursor(owner, f"{batch}-{file}"))
            if len(self.items) == self.limit:
                raise _Full


class _StaleWalk(_Walk):
    """A walk that stops at the batches and keeps those last changed before ``cutoff``."""

    def __init__(
        self,
        root: Path,
        scan: ScanDirectory,
        start: UploadListCursor | None,
        limit: int,
        budget: int,
        cutoff: datetime,
    ) -> None:
        super().__init__(root, scan, start, limit, budget)
        self.cutoff = cutoff
        self.stale: list[StaleUploadBatch] = []

    def batch(self, directory: Path, owner: str, batch: str) -> None:
        check_upload_directories(self.root, directory)
        names, _ = self.read(
            directory,
            lambda name: name in {STAGED_DIRECTORY, PUBLISHED_DIRECTORY},
            lambda _: True,
            2,
        )
        # Adding or publishing a file changes one of these directories, so the files
        # themselves are not read.
        seconds = directory.lstat().st_mtime
        for name in names:
            check_upload_directories(self.root, directory / name)
            seconds = max(seconds, (directory / name).lstat().st_mtime)
        changed = datetime.fromtimestamp(seconds, UTC)
        if changed >= self.cutoff:
            return
        self.stale.append(StaleUploadBatch(owner, batch, changed))
        if len(self.stale) == self.limit:
            self.advance(UploadListCursor.batch_end(owner, batch))
            raise _Full


def _bounded(value: int, maximum: int, reason: str) -> None:
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= maximum:
        raise UploadValidationError(reason)


class UploadListing:
    """List published objects under a private storage root without writing.

    Args:
        root: The configured storage root. Construction performs no I/O.
        scan_directory: Opens a directory's entries; defaults to ``os.scandir``.
    """

    def __init__(self, root: Path, *, scan_directory: ScanDirectory = os.scandir) -> None:
        self._root = Path(os.path.abspath(root))
        self._scan = scan_directory

    def list_page(
        self,
        namespace: UploadNamespace,
        after: UploadListCursor | None,
        limit: int,
        entry_budget: int,
    ) -> UploadListPage:
        """Return published objects strictly after ``after``, in position order.

        Every entry read from any directory counts toward ``entry_budget``, and a
        directory's entries are used only after the whole directory was read.

        Args:
            namespace: The namespace to list.
            after: The position to continue after, or ``None`` to start at the beginning.
            limit: Maximum objects to return, 1 to ``MAX_LIST_LIMIT``.
            entry_budget: Maximum directory entries to read, 1 to ``MAX_ENTRY_BUDGET``.

        Returns:
            A complete page, a full page, or an exhausted page (see ``UploadListPage``).
            A missing root or namespace directory gives a complete empty page.

        Raises:
            UploadValidationError: ``limit`` or ``entry_budget`` is out of range.
            UploadStorageError: A name is not canonical, a directory or object is
                unsafe, or reading failed. No partial result is returned.
        """
        _bounded(limit, MAX_LIST_LIMIT, "invalid_limit")
        _bounded(entry_budget, MAX_ENTRY_BUDGET, "invalid_entry_budget")
        walk = _Walk(self._root, self._scan, after, limit, entry_budget)
        complete, exhausted = self._run(walk, namespace)
        return UploadListPage(
            tuple(walk.items), None if complete else walk.resume, complete, exhausted
        )

    def list_stale_batches(
        self,
        namespace: UploadNamespace,
        cutoff: datetime,
        after: UploadListCursor | None,
        limit: int,
        entry_budget: int,
    ) -> StaleUploadBatchPage:
        """Return the batches last changed before ``cutoff``, in position order.

        Batches that were never published are included: a service that stopped half-way
        leaves its files in one, and ``list_page`` does not show it.

        Args:
            namespace: The namespace to list.
            cutoff: An aware time; a batch changed at or after it is skipped.
            after: The ``resume_after`` of the previous page, or ``None`` to start over.
            limit: Maximum batches to return, 1 to ``MAX_LIST_LIMIT``.
            entry_budget: Maximum directory entries to read, 1 to ``MAX_ENTRY_BUDGET``.

        Returns:
            A complete, a full or an exhausted page (see ``UploadListPage``).

        Raises:
            UploadValidationError: An argument is out of range, or ``cutoff`` has no zone.
            UploadStorageError: As ``list_page``. No partial result is returned.
        """
        _bounded(limit, MAX_LIST_LIMIT, "invalid_limit")
        _bounded(entry_budget, MAX_ENTRY_BUDGET, "invalid_entry_budget")
        if cutoff.tzinfo is None:
            raise UploadValidationError("invalid_cutoff")
        walk = _StaleWalk(self._root, self._scan, after, limit, entry_budget, cutoff)
        complete, exhausted = self._run(walk, namespace)
        return StaleUploadBatchPage(
            tuple(walk.stale), None if complete else walk.resume, complete, exhausted
        )

    def _run(self, walk: _Walk, namespace: UploadNamespace) -> tuple[bool, bool]:
        """Walk one namespace and return whether it is complete, then whether it ran out."""
        directory = self._root / namespace.name
        try:
            check_upload_directories(self._root, directory)
        except FileNotFoundError:
            return True, False
        except OSError:
            raise UploadStorageError("list_failed") from None
        try:
            walk.namespace(directory)
        except _Full:
            return False, False
        except _Exhausted:
            return False, True
        except OSError:
            raise UploadStorageError("list_failed") from None
        return True, False
