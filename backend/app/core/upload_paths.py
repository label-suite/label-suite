"""Safe filesystem path operations shared by private upload storage actions."""

from __future__ import annotations

import errno
import os
import re
import shutil
import stat
from pathlib import Path
from typing import BinaryIO

SEGMENT = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
"""Canonical lower-case namespace or owner directory name."""
DEVICE_NAME = re.compile(r"(?:con|prn|aux|nul|com[0-9]|lpt[0-9])")
"""Reserved device names that a segment must never equal."""
BATCH_NAME = re.compile(r"[0-9a-f]{32}")
"""A batch directory name."""
OBJECT_KEY = re.compile(r"([0-9a-f]{32})-([0-9a-f]{32})")
"""An object key: the batch directory name, a hyphen, and the published file name."""
STAGED_DIRECTORY = ".staged"
"""Batch subdirectory holding files that are not yet published."""
PUBLISHED_DIRECTORY = "objects"
"""Batch subdirectory holding published files."""

_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_DIRECTORY = getattr(os, "O_DIRECTORY", 0)


class UnsafeUploadPath(OSError):
    """A path is missing the required type or private access boundary."""


def _is_link(info: os.stat_result) -> bool:
    reparse_point = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0)
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & reparse_point
    )


def _is_private(info: os.stat_result) -> bool:
    return os.name != "posix" or not info.st_mode & 0o077


def check_upload_directories(root: Path, leaf: Path, *, create: bool = False) -> None:
    """Validate every directory from the filesystem root through an upload leaf."""
    for directory in (*reversed(leaf.parents), leaf):
        if create and directory != directory.parent:
            directory.mkdir(mode=0o700, exist_ok=True)
        info = directory.lstat()
        if (
            _is_link(info)
            or not stat.S_ISDIR(info.st_mode)
            or (directory.is_relative_to(root) and not _is_private(info))
        ):
            raise UnsafeUploadPath


def remove_upload_batch(root: Path, directory: Path) -> bool:
    """Remove one whole batch directory without following a link.

    Args:
        root: The storage root.
        directory: The batch directory, ``<root>/<namespace>/<owner>/<batch>``.

    Returns:
        ``True`` when it was removed, ``False`` when it, or its owner, was already gone.

    Raises:
        OSError: A directory on the way is unsafe, or the removal failed part-way; calling
            again removes what is left.
    """
    try:
        check_upload_directories(root, directory)
    except FileNotFoundError:
        if os.path.lexists(directory):
            raise
        return False
    shutil.rmtree(directory)
    return True


def prune_empty_batch(published: Path, batch: Path) -> None:
    """Remove a batch whose last published file is gone; keep one that still has files.

    Raises:
        OSError: A directory could not be removed for another reason than being in use.
    """
    try:
        published.rmdir()
    except OSError as error:
        if error.errno not in {errno.ENOTEMPTY, errno.EEXIST}:
            raise
        return
    batch.rmdir()


def _open_descriptor(path: Path, flags: int) -> int:
    if not (_DIRECTORY and _NOFOLLOW and os.open in os.supports_dir_fd):
        return os.open(path, flags, 0o600)
    directory = os.open(path.anchor, os.O_RDONLY | _DIRECTORY | _NOFOLLOW)
    try:
        for segment in path.parent.parts[1:]:
            child = os.open(segment, os.O_RDONLY | _DIRECTORY | _NOFOLLOW, dir_fd=directory)
            os.close(directory)
            directory = child
        return os.open(path.name, flags, 0o600, dir_fd=directory)
    finally:
        os.close(directory)


def upload_file_identity(info: os.stat_result) -> tuple[int, int, int, int]:
    """Return the stable identity of one private, regular, singly linked upload file."""
    if (
        _is_link(info)
        or not stat.S_ISREG(info.st_mode)
        or info.st_nlink != 1
        or not _is_private(info)
    ):
        raise UnsafeUploadPath
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns


def open_upload_file(path: Path, *, create: bool = False) -> BinaryIO:
    """Open one private upload file without following links or accepting replacement."""
    flags = os.O_RDWR | os.O_CREAT | os.O_EXCL if create else os.O_RDONLY
    expected = None if create else upload_file_identity(path.lstat())
    flags |= _NOFOLLOW | getattr(os, "O_BINARY", 0) | getattr(os, "O_NONBLOCK", 0)
    descriptor = _open_descriptor(path, flags)
    try:
        identity = upload_file_identity(os.fstat(descriptor))
        if expected is not None and expected != identity:
            raise UnsafeUploadPath
        return os.fdopen(descriptor, "r+b" if create else "rb")
    except BaseException:
        os.close(descriptor)
        raise
