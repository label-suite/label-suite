"""Test the bounded private upload listing against a real filesystem.

Directory reads are counted, reordered or failed through the listing's own
``scan_directory`` constructor argument, which wraps ``os.scandir``; nothing in ``app``
is patched. These tests touch only the filesystem, so they run once, not per database.
"""

import dataclasses
import errno
import hashlib
import os
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from os import DirEntry
from pathlib import Path

import pytest

from app.core.upload_listing import (
    StoredUploadObject,
    UploadListCursor,
    UploadListing,
    UploadListPage,
    UploadNamespace,
)
from app.core.upload_storage import UploadStorageError, UploadValidationError

pytestmark = pytest.mark.integration
NAMESPACE = UploadNamespace("profile-avatar")
FILE_END = "f" * 32

_Order = Callable[[list[DirEntry[str]]], list[DirEntry[str]]]


def _keep(entries: list[DirEntry[str]]) -> list[DirEntry[str]]:
    return entries


def _reverse(entries: list[DirEntry[str]]) -> list[DirEntry[str]]:
    return entries[::-1]


def _shuffle(entries: list[DirEntry[str]]) -> list[DirEntry[str]]:
    # A fixed-seed permutation: order by a salted digest of each name.
    return sorted(entries, key=lambda entry: hashlib.sha256(f"930:{entry.name}".encode()).digest())


class Scanner:
    """Wrap ``os.scandir`` to count entries, reorder them, or fail chosen directories."""

    def __init__(self, order: _Order = _keep) -> None:
        self.reads = 0
        self.order = order
        self.failures: dict[Path, OSError] = {}

    @contextmanager
    def __call__(self, path: Path) -> Iterator[Iterator[DirEntry[str]]]:
        if Path(path) in self.failures:
            raise self.failures[Path(path)]
        with os.scandir(path) as entries:
            yield self._count(self.order(list(entries)))

    def _count(self, entries: list[DirEntry[str]]) -> Iterator[DirEntry[str]]:
        for entry in entries:
            self.reads += 1
            yield entry


def _hex(seed: int) -> str:
    return f"{seed:032x}"


def _directory(path: Path) -> Path:
    for directory in (*reversed(path.parents), path):
        if not directory.exists():
            directory.mkdir(mode=0o700)
    return path


def _publish(
    root: Path, owner: str, batch: str, file: str, namespace: str = "profile-avatar"
) -> str:
    objects = _directory(root / namespace / owner / batch / "objects")
    descriptor = os.open(objects / file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.write(descriptor, f"{owner}/{batch}/{file}".encode())
    os.close(descriptor)
    return f"{batch}-{file}"


def _stage_only(root: Path, owner: str, batch: str) -> None:
    staged = _directory(root / "profile-avatar" / owner / batch / ".staged")
    (staged / _hex(1)).write_bytes(b"staged")
    (staged / _hex(1)).chmod(0o600)


def _snapshot(root: Path) -> dict[str, tuple[int, bytes | None]]:
    tree: dict[str, tuple[int, bytes | None]] = {}
    for path in sorted(root.rglob("*")):
        info = path.lstat()
        content = path.read_bytes() if path.is_file() and not path.is_symlink() else None
        tree[path.relative_to(root).as_posix()] = (info.st_mode, content)
    return tree


def _walk(
    listing: UploadListing, scanner: Scanner, limit: int, budget: int
) -> list[tuple[UploadListPage, UploadListCursor | None, int]]:
    pages: list[tuple[UploadListPage, UploadListCursor | None, int]] = []
    position: UploadListCursor | None = None
    for _ in range(100):
        scanner.reads = 0
        page = listing.list_page(NAMESPACE, position, limit, budget)
        pages.append((page, position, scanner.reads))
        if page.complete:
            return pages
        assert page.resume_after is not None
        position = page.resume_after
    raise AssertionError("listing never completed")


def _three_owners(root: Path) -> list[StoredUploadObject]:
    expected = [
        StoredUploadObject("owner-a", _publish(root, "owner-a", _hex(2), _hex(9))),
        StoredUploadObject("owner-a", _publish(root, "owner-a", _hex(3), _hex(1))),
        StoredUploadObject("owner-b", _publish(root, "owner-b", _hex(5), _hex(4))),
        StoredUploadObject("owner-c", _publish(root, "owner-c", _hex(1), _hex(7))),
        StoredUploadObject("owner-c", _publish(root, "owner-c", _hex(1), _hex(8))),
    ]
    return sorted(expected, key=lambda item: (item.owner_key, item.object_key))


@pytest.mark.parametrize("order", [_keep, _reverse, _shuffle])
def test_pages_follow_owner_then_object_order_and_resume(tmp_path: Path, order: _Order) -> None:
    root = tmp_path / "uploads"
    expected = _three_owners(root)
    scanner = Scanner(order)
    pages = _walk(UploadListing(root, scan_directory=scanner), scanner, 2, 1000)
    assert [item for page, _, _ in pages for item in page.items] == expected
    assert [page.complete for page, _, _ in pages] == [False, False, True]
    assert all(len(page.items) <= 2 and not page.exhausted for page, _, _ in pages)
    assert [page.resume_after for page, _, _ in pages] == [
        UploadListCursor(expected[1].owner_key, expected[1].object_key),
        UploadListCursor(expected[3].owner_key, expected[3].object_key),
        None,
    ]


def test_only_published_objects_of_the_namespace_are_listed(tmp_path: Path) -> None:
    root = tmp_path / "uploads"
    key = _publish(root, "owner-a", _hex(4), _hex(5))
    _stage_only(root, "owner-a", _hex(2))
    _directory(root / "profile-avatar" / "owner-a" / _hex(3))
    _directory(root / "profile-avatar" / "owner-b")
    _publish(root, "owner-a", _hex(6), _hex(7), namespace="other-space")
    before = _snapshot(root)
    page = UploadListing(root).list_page(NAMESPACE, None, 10, 1000)
    assert page == UploadListPage((StoredUploadObject("owner-a", key),), None, True, False)
    assert [field.name for field in dataclasses.fields(page.items[0])] == [
        "owner_key",
        "object_key",
    ]
    assert _snapshot(root) == before


@pytest.mark.parametrize("create_root", [False, True])
def test_a_missing_root_or_namespace_is_a_complete_empty_page(
    tmp_path: Path, create_root: bool
) -> None:
    root = tmp_path / "uploads"
    if create_root:
        _directory(root)
    page = UploadListing(root).list_page(NAMESPACE, None, 10, 100)
    assert page == UploadListPage((), None, True, False)
    assert root.exists() is create_root
    assert not (root / "profile-avatar").exists()


def test_invalid_namespace_start_or_bounds_are_refused_without_reading(tmp_path: Path) -> None:
    root = tmp_path / "uploads"
    _three_owners(root)
    scanner = Scanner()
    listing = UploadListing(root, scan_directory=scanner)
    for name in ("Profile-avatar", "profile/avatar", "profile\\avatar"):
        with pytest.raises(UploadValidationError, match="invalid_namespace"):
            UploadNamespace(name)
    for owner, key in (("owner/a", f"{_hex(1)}-{_hex(2)}"), ("owner-a", "not-a-key")):
        with pytest.raises(UploadValidationError, match="invalid_cursor"):
            UploadListCursor(owner, key)
    for limit, budget, reason in (
        (0, 10, "invalid_limit"),
        (1001, 10, "invalid_limit"),
        (1, 0, "invalid_entry_budget"),
        (1, 200001, "invalid_entry_budget"),
    ):
        with pytest.raises(UploadValidationError, match=reason):
            listing.list_page(NAMESPACE, None, limit, budget)
    assert scanner.reads == 0


def _symlink_owner(root: Path) -> None:
    target = _directory(root.parent / "elsewhere")
    (root / "profile-avatar" / "owner-b").symlink_to(target, target_is_directory=True)


def _hard_link(root: Path) -> None:
    objects = root / "profile-avatar" / "owner-b" / _hex(8) / "objects"
    _publish(root, "owner-b", _hex(8), _hex(1))
    os.link(objects / _hex(1), root.parent / "second-name")


@pytest.mark.parametrize(
    "corrupt",
    [
        _symlink_owner,
        lambda root: _directory(root / "profile-avatar" / "Owner-b"),
        lambda root: _directory(root / "profile-avatar" / "owner-b" / "not-a-batch"),
        lambda root: _directory(
            root / "profile-avatar" / "owner-b" / _hex(8) / "objects" / _hex(2)
        ),
        lambda root: _publish(root, "owner-b", _hex(8), "photo.png"),
        _hard_link,
    ],
    ids=[
        "symlink-owner",
        "owner-name",
        "batch-name",
        "directory-object",
        "object-name",
        "hard-link",
    ],
)
def test_unsafe_or_noncanonical_structures_fail_without_partial_results(
    tmp_path: Path, corrupt: Callable[[Path], object]
) -> None:
    root = tmp_path / "uploads"
    _publish(root, "owner-a", _hex(1), _hex(2))
    corrupt(root)
    before = _snapshot(root)
    with pytest.raises(UploadStorageError) as failure:
        UploadListing(root).list_page(NAMESPACE, None, 10, 1000)
    assert str(tmp_path) not in str(failure.value)
    assert "owner" not in str(failure.value)
    assert _snapshot(root) == before


@pytest.mark.parametrize(
    "error", [PermissionError(errno.EACCES, "denied"), OSError(errno.EIO, "io")], ids=str
)
def test_read_failures_return_nothing_and_a_retry_matches_an_unfailed_run(
    tmp_path: Path, error: OSError
) -> None:
    root = tmp_path / "uploads"
    expected = _three_owners(root)
    first = UploadListCursor(expected[0].owner_key, expected[0].object_key)
    clean = UploadListing(root).list_page(NAMESPACE, first, 10, 1000)
    scanner = Scanner()
    scanner.failures[root / "profile-avatar" / "owner-b"] = error
    listing = UploadListing(root, scan_directory=scanner)
    with pytest.raises(UploadStorageError) as failure:
        listing.list_page(NAMESPACE, first, 10, 1000)
    assert str(tmp_path) not in str(failure.value)
    assert failure.value.__cause__ is None
    scanner.failures.clear()
    assert listing.list_page(NAMESPACE, first, 10, 1000) == clean
    assert clean.items == tuple(expected[1:])


def _eight_owners(root: Path) -> StoredUploadObject:
    for index in range(8):
        for batch in range(3):
            _stage_only(root, f"owner-{index}", _hex(batch + 1))
    return StoredUploadObject("owner-7", _publish(root, "owner-7", _hex(9), _hex(4)))


@pytest.mark.parametrize("order", [_reverse, _shuffle])
def test_many_small_directories_advance_within_the_entry_budget(
    tmp_path: Path, order: _Order
) -> None:
    root = tmp_path / "uploads"
    found = _eight_owners(root)
    runs = []
    for each in (_keep, order):
        scanner = Scanner(each)
        runs.append(_walk(UploadListing(root, scan_directory=scanner), scanner, 10, 20))
    assert [(page, start) for page, start, _ in runs[0]] == [
        (page, start) for page, start, _ in runs[1]
    ]
    pages = runs[0]
    assert len(pages) > 2
    assert [item for page, _, _ in pages for item in page.items] == [found]
    for page, start, reads in pages:
        assert reads <= 20
        if page.complete:
            continue
        assert page.exhausted and page.resume_after is not None
        assert start is None or page.resume_after > start
        assert page.resume_after.object_key.endswith(f"-{FILE_END}") or page.items


def test_entries_before_the_start_count_and_a_half_read_directory_is_discarded(
    tmp_path: Path,
) -> None:
    root = tmp_path / "uploads"
    keys = [_publish(root, "owner-a", _hex(1), _hex(file + 1)) for file in range(15)]
    _stage_only(root, "owner-a", _hex(2))
    _stage_only(root, "owner-a", _hex(3))
    last = _publish(root, "owner-a", _hex(4), _hex(1))
    scanner = Scanner()
    listing = UploadListing(root, scan_directory=scanner)
    start = UploadListCursor("owner-a", keys[-1])
    page = listing.list_page(NAMESPACE, start, 10, 25)
    assert scanner.reads == 25
    assert page == UploadListPage((), UploadListCursor.batch_end("owner-a", _hex(3)), False, True)
    assert page.resume_after is not None and page.resume_after > start
    following = listing.list_page(NAMESPACE, page.resume_after, 10, 25)
    assert following == UploadListPage((StoredUploadObject("owner-a", last),), None, True, False)


def test_one_directory_larger_than_the_budget_returns_no_position(tmp_path: Path) -> None:
    root = tmp_path / "uploads"
    for file in range(30):
        _publish(root, "owner-a", _hex(1), _hex(file + 1))
    before = _snapshot(root)
    page = UploadListing(root).list_page(NAMESPACE, None, 10, 10)
    assert page == UploadListPage((), None, False, True)
    assert _snapshot(root) == before
