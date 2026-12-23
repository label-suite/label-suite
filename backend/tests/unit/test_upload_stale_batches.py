"""Finding and deleting whole old batches of the private upload storage.

Spec ``upload-storage`` "維護服務可以找出並刪掉整批舊檔案": batches that were never published
are listed too, because a service that stops half-way leaves them behind. The tests use a real
directory tree and age it with ``os.utime``; only the entry reads and a failing removal go
through the listing's own ``scan_directory`` argument or a patched ``shutil.rmtree``.
"""

import dataclasses
import io
import os
import shutil
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.core.upload_listing import (
    MAX_ENTRY_BUDGET,
    MAX_LIST_LIMIT,
    StaleUploadBatch,
    UploadListCursor,
    UploadListing,
    UploadNamespace,
)
from app.core.upload_storage import (
    UploadDeleteOutcome,
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)

NOW = datetime(2026, 12, 22, 9, 0, tzinfo=UTC)
CUTOFF = NOW - timedelta(hours=24)
NAMESPACE = UploadNamespace("dataset-source")
SCOPE = UploadScope("dataset-source", "owner-a")
POLICY = UploadPolicy(1024, {".json": "application/json"}, lambda _stream, _type: True)


def _age(root: Path, batch: str, hours: int) -> datetime:
    """Set the last change of everything under ``batch`` to ``hours`` before ``NOW``."""
    [directory] = root.glob(f"*/*/{batch}")
    moment = NOW - timedelta(hours=hours)
    for path in (*sorted(directory.rglob("*"), reverse=True), directory):
        os.utime(path, (moment.timestamp(), moment.timestamp()))
    return moment


def _batch(root: Path, *, scope: UploadScope = SCOPE, publish: bool = True) -> tuple[str, str]:
    """Store one file and return its batch and its object key."""
    batch = UploadStorage(root).begin(scope)
    key = batch.stage(io.BytesIO(b"[]"), "CANARY-FILE.json", POLICY).object_key
    if publish:
        batch.publish()
    return key.partition("-")[0], key


def _tree(root: Path) -> list[tuple[str, int]]:
    return sorted((str(path), path.lstat().st_mtime_ns) for path in root.rglob("*"))


def _walk(root: Path, limit: int, budget: int = 1000) -> list[StaleUploadBatch]:
    listing = UploadListing(root)
    found: list[StaleUploadBatch] = []
    position: UploadListCursor | None = None
    for _ in range(50):
        page = listing.list_stale_batches(NAMESPACE, CUTOFF, position, limit, budget)
        assert len(page.items) <= limit
        found.extend(page.items)
        if page.complete:
            return found
        assert page.resume_after is not None and page.resume_after != position
        position = page.resume_after
    raise AssertionError("listing never completed")


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return tmp_path / "uploads"


def test_old_batches_are_listed_whether_or_not_they_were_published(root: Path) -> None:
    """Scenario: 列出含未定稿的舊批次."""
    published, _ = _batch(root)
    staged, _ = _batch(root, publish=False)
    recent, _ = _batch(root)
    elsewhere, _ = _batch(root, scope=UploadScope("task-guideline", "owner-a"))
    moment = _age(root, published, 25)
    _age(root, staged, 25)
    _age(root, recent, 23)
    _age(root, elsewhere, 25)
    before = _tree(root)

    found = _walk(root, limit=1)

    assert found == sorted(
        (StaleUploadBatch("owner-a", batch, moment) for batch in (published, staged)),
        key=lambda item: item.batch,
    )
    assert [f.name for f in dataclasses.fields(StaleUploadBatch)] == [
        "owner_key",
        "batch",
        "last_modified",
    ]
    assert "CANARY" not in repr(found) and str(root) not in repr(found)
    assert _tree(root) == before


def test_a_batch_that_stopped_before_its_first_file_is_listed(root: Path) -> None:
    batch, _ = _batch(root)
    [directory] = root.glob(f"*/*/{batch}")
    shutil.rmtree(directory / "objects")
    _age(root, batch, 25)

    assert [item.batch for item in _walk(root, limit=5)] == [batch]


def test_a_recent_change_inside_an_old_batch_keeps_it(root: Path) -> None:
    batch, _ = _batch(root, publish=False)
    _age(root, batch, 25)
    [staged] = root.glob(f"*/*/{batch}/.staged")
    os.utime(staged, (NOW.timestamp(), NOW.timestamp()))

    assert _walk(root, limit=5) == []


def test_an_exhausted_budget_continues_from_where_it_stopped(root: Path) -> None:
    batches = []
    for owner in ("owner-a", "owner-b", "owner-c"):
        for _ in range(2):
            batch, _ = _batch(root, scope=UploadScope("dataset-source", owner))
            _age(root, batch, 25)
            batches.append(batch)
    listing = UploadListing(root)

    first = listing.list_stale_batches(NAMESPACE, CUTOFF, None, 100, 7)

    assert (first.complete, first.exhausted) == (False, True)
    assert 0 < len(first.items) < len(batches)
    assert first.resume_after is not None
    assert sorted(item.batch for item in _walk(root, limit=100, budget=9)) == sorted(batches)


def test_a_missing_namespace_is_a_complete_empty_page(root: Path) -> None:
    page = UploadListing(root).list_stale_batches(NAMESPACE, CUTOFF, None, 10, 10)

    assert (page.items, page.resume_after, page.complete) == ((), None, True)


@pytest.mark.parametrize(
    ("limit", "budget", "cutoff", "reason"),
    [
        (0, 10, CUTOFF, "invalid_limit"),
        (MAX_LIST_LIMIT + 1, 10, CUTOFF, "invalid_limit"),
        (1, 0, CUTOFF, "invalid_entry_budget"),
        (1, MAX_ENTRY_BUDGET + 1, CUTOFF, "invalid_entry_budget"),
        (1, 10, CUTOFF.replace(tzinfo=None), "invalid_cutoff"),
    ],
)
def test_wrong_arguments_are_refused_before_reading(
    root: Path, limit: int, budget: int, cutoff: datetime, reason: str
) -> None:
    with pytest.raises(UploadValidationError, match=reason):
        UploadListing(root).list_stale_batches(NAMESPACE, cutoff, None, limit, budget)


def test_deleting_a_batch_removes_all_of_it_and_nothing_else(root: Path) -> None:
    """Scenario: 刪掉一整批."""
    storage = UploadStorage(root)
    gone, gone_key = _batch(root)
    staged, _ = _batch(root, publish=False)
    kept, kept_key = _batch(root)

    assert storage.delete_batch(SCOPE, gone) is UploadDeleteOutcome.DELETED
    assert storage.delete_batch(SCOPE, gone) is UploadDeleteOutcome.NOT_FOUND
    assert storage.delete_batch(SCOPE, staged) is UploadDeleteOutcome.DELETED
    assert (
        storage.delete_batch(UploadScope("dataset-source", "nobody"), gone)
        is UploadDeleteOutcome.NOT_FOUND
    )

    assert [path.name for path in (root / "dataset-source" / "owner-a").iterdir()] == [kept]
    with storage.open(SCOPE, kept_key) as stored:
        assert stored.read() == b"[]"
    assert gone_key != kept_key


@pytest.mark.parametrize("batch", ["", "..", "a" * 31, "A" * 32, f"{'a' * 32}-{'b' * 32}"])
def test_a_batch_name_that_is_not_one_is_refused(root: Path, batch: str) -> None:
    with pytest.raises(UploadValidationError, match="invalid_batch"):
        UploadStorage(root).delete_batch(SCOPE, batch)


def test_a_failed_removal_is_reported_and_can_be_repeated(
    root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: 刪除時儲存故障."""
    storage = UploadStorage(root)
    batch, _ = _batch(root)

    def broken(path: Path) -> None:
        raise OSError(f"CANARY {path}")

    with monkeypatch.context() as patched:
        patched.setattr(shutil, "rmtree", broken)
        with pytest.raises(UploadStorageError) as caught:
            storage.delete_batch(SCOPE, batch)

    assert str(caught.value) == "delete_failed"
    assert caught.value.__cause__ is None and caught.value.__suppress_context__
    assert storage.delete_batch(SCOPE, batch) is UploadDeleteOutcome.DELETED


def test_a_linked_batch_is_neither_listed_nor_deleted(root: Path, tmp_path: Path) -> None:
    """Scenario: 不跟隨連結."""
    batch, _ = _batch(root)
    outside = tmp_path / "outside"
    [directory] = root.glob(f"*/*/{batch}")
    directory.rename(outside)
    directory.symlink_to(outside, target_is_directory=True)
    before = _tree(outside)

    with pytest.raises(UploadStorageError, match="list_failed"):
        UploadListing(root).list_stale_batches(NAMESPACE, CUTOFF, None, 10, 100)
    with pytest.raises(UploadStorageError, match="delete_failed"):
        UploadStorage(root).delete_batch(SCOPE, batch)

    assert _tree(outside) == before
