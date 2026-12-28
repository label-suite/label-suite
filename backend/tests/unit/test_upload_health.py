"""Telling a storage that cannot be used from a file that is gone (export-files design D8)."""

import os
from collections.abc import Callable
from pathlib import Path

import pytest

from app.core.upload_health import check_available
from app.core.upload_storage import UploadScope, UploadStorageError

SCOPE = UploadScope("made-up", "a" * 32)


@pytest.fixture
def root(tmp_path: Path) -> Path:
    directory = tmp_path / "CANARY-uploads"
    directory.mkdir(mode=0o700)
    return directory


def _state(path: Path) -> list[tuple[str, int, int]]:
    """Return every entry below ``path`` with its mode and its last change."""
    entries = [path, *sorted(path.rglob("*"))] if path.exists() else []
    return [(str(e), e.lstat().st_mode, e.lstat().st_mtime_ns) for e in entries]


def _nothing(_: Path) -> None: ...


def _namespace(root: Path) -> None:
    (root / SCOPE.namespace).mkdir(mode=0o700)


def _owner(root: Path) -> None:
    _namespace(root)
    (root / SCOPE.namespace / SCOPE.owner_key).mkdir(mode=0o700)


@pytest.mark.parametrize("prepare", [_nothing, _namespace, _owner])
def test_a_safe_root_is_enough(root: Path, prepare: Callable[[Path], None]) -> None:
    """Below it nothing may have been stored yet, or everything was deleted."""
    prepare(root)
    before = _state(root.parent)

    check_available(root, SCOPE)

    assert _state(root.parent) == before


def _gone(root: Path) -> None:
    root.rename(root.with_name("CANARY-moved"))


def _a_file(root: Path) -> None:
    root.rmdir()
    root.write_bytes(b"")


def _a_link(root: Path) -> None:
    root.rename(root.with_name("CANARY-moved"))
    root.symlink_to(root.with_name("CANARY-moved"), target_is_directory=True)


def _readable_by_others(root: Path) -> None:
    root.chmod(0o755)


def _open_namespace(root: Path) -> None:
    _owner(root)
    (root / SCOPE.namespace).chmod(0o750)


def _linked_namespace(root: Path) -> None:
    (root / "elsewhere").mkdir(mode=0o700)
    (root / SCOPE.namespace).symlink_to(root / "elsewhere", target_is_directory=True)


def _open_owner(root: Path) -> None:
    _owner(root)
    (root / SCOPE.namespace / SCOPE.owner_key).chmod(0o755)


def _file_for_owner(root: Path) -> None:
    _namespace(root)
    (root / SCOPE.namespace / SCOPE.owner_key).write_bytes(b"")


@pytest.mark.skipif(os.name != "posix", reason="POSIX permissions")
@pytest.mark.parametrize(
    "breaks",
    [
        *(_gone, _a_file, _a_link, _readable_by_others),
        *(_open_namespace, _linked_namespace, _open_owner, _file_for_owner),
    ],
)
def test_what_cannot_be_used_is_a_failure_of_the_storage(
    root: Path, breaks: Callable[[Path], None]
) -> None:
    breaks(root)
    before = _state(root.parent)

    with pytest.raises(UploadStorageError) as caught:
        check_available(root, SCOPE)

    assert "CANARY" not in f"{caught.value!r} {caught.value}"
    assert caught.value.__cause__ is None
    assert caught.value.__suppress_context__
    assert _state(root.parent) == before
