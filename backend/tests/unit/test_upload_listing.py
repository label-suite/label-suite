"""Pure input checks and position ordering of the private upload listing."""

from collections.abc import Iterator
from contextlib import AbstractContextManager
from os import DirEntry
from pathlib import Path

import pytest

from app.core.upload_listing import (
    MAX_ENTRY_BUDGET,
    MAX_LIST_LIMIT,
    UploadListCursor,
    UploadListing,
    UploadNamespace,
)
from app.core.upload_storage import UploadValidationError

BATCH = "a" * 32
NEXT_BATCH = "a" * 31 + "b"
FILE = "0" * 32


def _never_scan(path: Path) -> AbstractContextManager[Iterator[DirEntry[str]]]:
    raise AssertionError(f"no directory may be read: {path.name}")


@pytest.mark.parametrize(
    "name", ["", "Profile-avatar", "PROFILE-AVATAR", "a/b", r"a\b", "..", "con", "a" * 65]
)
def test_namespace_accepts_only_canonical_segments(name: str) -> None:
    with pytest.raises(UploadValidationError, match="invalid_namespace"):
        UploadNamespace(name)


@pytest.mark.parametrize(
    ("owner", "object_key"),
    [
        ("Owner", f"{BATCH}-{FILE}"),
        ("owner/x", f"{BATCH}-{FILE}"),
        ("owner", f"{BATCH.upper()}-{FILE}"),
        ("owner", f"{BATCH}_{FILE}"),
        ("owner", f"{BATCH}-{FILE}/x"),
        ("owner", f"{BATCH}-{FILE[:-1]}"),
        ("owner", ""),
    ],
)
def test_cursor_rejects_noncanonical_positions(owner: str, object_key: str) -> None:
    with pytest.raises(UploadValidationError, match="invalid_cursor"):
        UploadListCursor(owner, object_key)


@pytest.mark.parametrize("limit", [0, -1, MAX_LIST_LIMIT + 1, True])
def test_list_page_rejects_limits_before_reading(tmp_path: Path, limit: int) -> None:
    listing = UploadListing(tmp_path, scan_directory=_never_scan)
    with pytest.raises(UploadValidationError, match="invalid_limit"):
        listing.list_page(UploadNamespace("profile-avatar"), None, limit, 10)


@pytest.mark.parametrize("budget", [0, -1, MAX_ENTRY_BUDGET + 1, True])
def test_list_page_rejects_entry_budgets_before_reading(tmp_path: Path, budget: int) -> None:
    listing = UploadListing(tmp_path, scan_directory=_never_scan)
    with pytest.raises(UploadValidationError, match="invalid_entry_budget"):
        listing.list_page(UploadNamespace("profile-avatar"), None, 1, budget)


def test_interface_ceilings_are_fixed() -> None:
    assert (MAX_LIST_LIMIT, MAX_ENTRY_BUDGET) == (1000, 200000)


def test_batch_boundary_sorts_after_its_objects_and_before_the_next_batch() -> None:
    boundary = UploadListCursor.batch_end("owner", BATCH)
    assert boundary == UploadListCursor("owner", f"{BATCH}-{'f' * 32}")
    for file in (FILE, "e" * 32, "f" * 31 + "e"):
        assert UploadListCursor("owner", f"{BATCH}-{file}") < boundary
    assert boundary < UploadListCursor("owner", f"{NEXT_BATCH}-{FILE}")
    assert boundary < UploadListCursor.batch_end("owner", NEXT_BATCH)


def test_owner_boundary_sorts_after_the_owner_and_before_the_next_owner() -> None:
    boundary = UploadListCursor.owner_end("owner")
    assert boundary == UploadListCursor("owner", f"{'f' * 32}-{'f' * 32}")
    assert UploadListCursor.batch_end("owner", "f" * 32) <= boundary
    assert UploadListCursor("owner", f"{'f' * 32}-{FILE}") < boundary
    for next_owner in ("owner-0", "ownes", "p"):
        assert boundary < UploadListCursor(next_owner, f"{'0' * 32}-{FILE}")
