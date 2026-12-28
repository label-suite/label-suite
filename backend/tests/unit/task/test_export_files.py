"""Storing an export's file and opening it again once it is proved the same (export-files 5.2)."""

import hashlib
import os
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import BinaryIO

import pytest

from app.core.upload_storage import UploadScope, UploadStorage, UploadStorageError
from app.modules.task.export_files import (
    MAX_EXPORT_BYTES,
    ExportFileDamagedError,
    ExportFileNotStoredError,
    ExportFileStore,
    ExportTooLargeError,
    WrittenExport,
    discard_export,
)

TASK = uuid.UUID(int=7)
NAME = "T-001-json.json"
BODY = b'{"rows":[1,2,3]}'


@pytest.fixture
def root(tmp_path: Path) -> Path:
    directory = tmp_path / "uploads"
    directory.mkdir(mode=0o700)
    return directory


def _files(root: Path) -> list[Path]:
    return [path for path in root.rglob("*") if path.is_file()]


def _written(root: Path) -> tuple[ExportFileStore, WrittenExport]:
    store = ExportFileStore(root)
    return store, store.write(TASK, NAME, [BODY])


def _open(store: ExportFileStore, file: WrittenExport) -> BinaryIO:
    return store.open_verified(TASK, file.ref, file.sha256, file.size)


def test_the_size_and_the_digest_are_those_of_the_bytes_handed_over(root: Path) -> None:
    big = os.urandom(200_000)
    file = ExportFileStore(root).write(TASK, NAME, iter([b"", BODY[:3], b"", big, BODY[3:], b""]))
    body = BODY[:3] + big + BODY[3:]

    assert (file.size, file.sha256) == (len(body), hashlib.sha256(body).hexdigest())
    [stored] = _files(root)
    assert stored.read_bytes() == body
    assert stored.relative_to(root).parts[:2] == ("task-export", TASK.hex)
    with _open(ExportFileStore(root), file) as stream:
        assert stream.read() == body


def test_a_file_without_bytes_is_a_file(root: Path) -> None:
    store = ExportFileStore(root)
    file = store.write(TASK, NAME, [])

    assert file.size == 0
    with _open(store, file) as stream:
        assert stream.read() == b""


def test_the_limit_is_one_gigabyte_unless_it_is_given() -> None:
    assert MAX_EXPORT_BYTES == 1_073_741_824


def test_a_file_may_fill_the_limit_and_not_exceed_it(root: Path) -> None:
    store = ExportFileStore(root, max_bytes=100_000)
    asked: list[int] = []

    def endless() -> Iterator[bytes]:
        while True:
            asked.append(1)
            yield b"x" * 1_000

    with pytest.raises(ExportTooLargeError):
        store.write(TASK, NAME, [b"x" * 100_000, b"y"])
    with pytest.raises(ExportTooLargeError):
        store.write(TASK, NAME, endless())
    assert len(asked) == 101
    assert _files(root) == []

    assert store.write(TASK, NAME, [b"x" * 100_000]).size == 100_000


class ProducerError(Exception):
    """An error of whoever makes the content."""


@pytest.mark.parametrize(
    "error",
    [ProducerError("CANARY"), UploadStorageError("theirs"), KeyboardInterrupt()],
)
def test_the_producers_own_exception_comes_out_unchanged(root: Path, error: BaseException) -> None:
    def broken() -> Iterator[bytes]:
        yield BODY
        raise error

    with pytest.raises(type(error)) as raised:
        ExportFileStore(root).write(TASK, NAME, broken())

    assert raised.value is error
    assert _files(root) == []


def test_a_file_that_cannot_be_published_leaves_nothing(root: Path) -> None:
    def meddling() -> Iterator[bytes]:
        yield BODY
        [staged] = _files(root)
        (staged.parent / "stranger").write_bytes(b"")

    with pytest.raises(ExportFileNotStoredError):
        ExportFileStore(root).write(TASK, NAME, meddling())

    assert _files(root) == []


def test_a_root_others_can_read_takes_no_file(root: Path) -> None:
    root.chmod(0o755)

    with pytest.raises(ExportFileNotStoredError):
        ExportFileStore(root).write(TASK, NAME, [BODY])


def _flip(path: Path) -> None:
    content = bytearray(path.read_bytes())
    content[3] ^= 1
    path.write_bytes(content)


def _shorten(path: Path) -> None:
    os.truncate(path, 5)


def _extend(path: Path) -> None:
    path.write_bytes(path.read_bytes() + b"x")


def _delete(path: Path) -> None:
    path.unlink()


@pytest.mark.parametrize("damage", [_flip, _shorten, _extend, _delete])
def test_a_file_that_is_not_the_same_is_damaged(root: Path, damage: Callable[[Path], None]) -> None:
    store, file = _written(root)
    damage(_files(root)[0])

    with pytest.raises(ExportFileDamagedError):
        _open(store, file)


def test_the_file_of_another_task_is_not_there(root: Path) -> None:
    store, file = _written(root)

    with pytest.raises(ExportFileDamagedError):
        store.open_verified(uuid.UUID(int=8), file.ref, file.sha256, file.size)


def _move_root(root: Path) -> Callable[[], object]:
    moved = root.rename(root.with_name("moved"))
    return lambda: moved.rename(root)


def _open_root(root: Path) -> Callable[[], object]:
    root.chmod(0o755)
    return lambda: root.chmod(0o700)


def _lock_file(root: Path) -> Callable[[], object]:
    [path] = _files(root)
    mode = path.stat().st_mode & 0o777
    path.chmod(0)
    return lambda: path.chmod(mode)


@pytest.mark.parametrize("fault", [_move_root, _open_root, _lock_file])
def test_a_storage_that_cannot_be_used_is_no_damage(
    root: Path, fault: Callable[[Path], Callable[[], object]]
) -> None:
    store, file = _written(root)
    repair = fault(root)

    with pytest.raises(UploadStorageError):
        _open(store, file)

    repair()
    with _open(store, file) as stream:
        assert stream.read() == BODY


class WriteOnly(UploadStorage):
    """Opens files so that the first read fails with the system's ``EBADF``."""

    opened: BinaryIO | None = None

    def open(self, scope: UploadScope, object_key: str) -> BinaryIO:
        self.opened = os.fdopen(os.open(os.devnull, os.O_WRONLY), "rb")
        return self.opened


def test_a_read_that_fails_is_no_damage_and_closes_the_file(root: Path) -> None:
    _, file = _written(root)
    storage = WriteOnly(root)

    with pytest.raises(UploadStorageError):
        ExportFileStore(root, storage=storage).open_verified(TASK, file.ref, "0" * 64, 0)

    assert storage.opened is not None
    assert storage.opened.closed


def test_an_open_file_can_be_read_to_the_end_after_it_was_deleted(root: Path) -> None:
    store, file = _written(root)
    with _open(store, file) as stream:
        store.delete(TASK, file.ref)
        assert _files(root) == []
        assert stream.read() == BODY


def test_deleting_twice_is_fine_and_a_fault_is_told(root: Path) -> None:
    store, file = _written(root)
    store.delete(TASK, file.ref)
    store.delete(TASK, file.ref)

    root.rename(root.with_name("moved"))
    with pytest.raises(UploadStorageError):
        store.delete(TASK, file.ref)


def test_a_file_nobody_will_use_is_discarded_and_a_fault_left_to_the_clean_up(root: Path) -> None:
    _, file = _written(root)
    discard_export(file)
    assert _files(root) == []

    _, other = _written(root)
    moved = root.rename(root.with_name("moved"))
    discard_export(other)
    assert len(_files(moved)) == 1


def test_what_was_written_does_not_print_where_it_is(root: Path) -> None:
    _, file = _written(root)

    assert file.ref not in repr(file)
    assert file.sha256 not in repr(file)
