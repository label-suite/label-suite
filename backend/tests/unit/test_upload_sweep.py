"""Deleting old batches that nobody refers to (export-files design D10)."""

import io
import os
from collections.abc import Collection
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from app.core.upload_listing import StaleUploadBatch, UploadListing
from app.core.upload_storage import (
    UploadDeleteOutcome,
    UploadPolicy,
    UploadScope,
    UploadStorage,
    UploadStorageError,
    UploadValidationError,
)
from app.core.upload_sweep import StaleBatchSweeper, SweepOutcome, SweepPolicy

NOW = datetime(2026, 12, 24, 12, 0, tzinfo=UTC)
SPACE, OTHER = "made-up", "another"
OWNER = "a" * 32
ANYTHING = UploadPolicy(64, {".json": "application/json"}, lambda _stream, _type: True)


@pytest.fixture
def root(tmp_path: Path) -> Path:
    return tmp_path / "uploads"


def _leave(root: Path, hours: int = 25, *, space: str = SPACE, publish: bool = True) -> str:
    """Store a batch that was last changed so long ago; return its object key."""
    batch = UploadStorage(root).begin(UploadScope(space, OWNER))
    key = batch.stage(io.BytesIO(b"[]"), "made-up.json", ANYTHING).object_key
    if publish:
        batch.publish()
    directory = root / space / OWNER / key.partition("-")[0]
    moment = (NOW - timedelta(hours=hours)).timestamp()
    for entry in (*sorted(directory.rglob("*"), reverse=True), directory):
        os.utime(entry, (moment, moment))
    return key


def _left(root: Path, space: str = SPACE) -> set[str]:
    return {each.name for each in (root / space / OWNER).iterdir()}


def _batches(*keys: str) -> set[str]:
    return {key.partition("-")[0] for key in keys}


class _References:
    """Answers with these keys and notes which batches it was asked about."""

    def __init__(self, *keys: str) -> None:
        self.keys, self.asked = keys, list[tuple[tuple[str, str], ...]]()

    def __call__(self, batches: Collection[StaleUploadBatch]) -> Collection[str]:
        self.asked.append(tuple((each.owner_key, each.batch) for each in batches))
        return self.keys


def _sweep(
    root: Path,
    references: Any = None,
    *,
    storage: UploadStorage | None = None,
    listing: UploadListing | None = None,
    spaces: tuple[str, ...] = (SPACE,),
    timer: Any = lambda: 0.0,
    **policy: Any,
) -> SweepOutcome:
    return StaleBatchSweeper(
        storage=storage or UploadStorage(root),
        listing=listing or UploadListing(root),
        policy=SweepPolicy(**policy),
        clock=lambda: NOW,
        timer=timer,
    ).sweep(spaces, references or _References())


def test_what_is_referred_to_or_new_stays_and_the_rest_goes(root: Path) -> None:
    used, new = _leave(root), _leave(root, 23)
    _leave(root)
    _leave(root, publish=False)
    other = _leave(root, space=OTHER)
    references = _References(used)

    outcome = _sweep(root, references)

    assert outcome == SweepOutcome(seen=3, deleted=2, failed=0, complete=True)
    assert _left(root) == _batches(used, new)
    assert _left(root, OTHER) == _batches(other)
    [asked] = references.asked
    assert {owner for owner, _ in asked} == {OWNER}
    assert len(asked) == 3
    assert _batches(used) < {batch for _, batch in asked}


def test_every_namespace_is_swept_and_a_second_run_finds_nothing(root: Path) -> None:
    _leave(root)
    _leave(root, space=OTHER)

    assert _sweep(root, spaces=(SPACE, OTHER)) == SweepOutcome(2, 2, 0, True)
    assert _sweep(root, spaces=(SPACE, OTHER)) == SweepOutcome(0, 0, 0, True)


class _Stuck(UploadStorage):
    """Refuses to delete some batches."""

    def __init__(self, root: Path, stuck: Collection[str]) -> None:
        super().__init__(root)
        self._stuck = stuck

    def delete_batch(self, scope: UploadScope, batch: str) -> UploadDeleteOutcome:
        if batch in self._stuck:
            raise UploadStorageError("delete_failed")
        return super().delete_batch(scope, batch)


def test_what_cannot_be_deleted_counts_as_failed_and_never_for_the_limit(root: Path) -> None:
    batches = sorted(_batches(*(_leave(root) for _ in range(6))))
    storage = _Stuck(root, batches[:3])

    first = _sweep(root, storage=storage, max_deletes=2)
    second = _sweep(root, storage=storage, max_deletes=2)

    assert first == SweepOutcome(seen=6, deleted=2, failed=3, complete=False)
    assert second == SweepOutcome(seen=4, deleted=1, failed=3, complete=True)
    assert _left(root) == set(batches[:3])


def test_the_limit_may_be_reached_exactly(root: Path) -> None:
    for _ in range(2):
        _leave(root)

    assert _sweep(root, max_deletes=2) == SweepOutcome(2, 2, 0, True)


def test_pages_go_on_where_the_last_one_ended(root: Path) -> None:
    used = _leave(root)
    for _ in range(4):
        _leave(root)

    assert _sweep(root, _References(used), page_size=2) == SweepOutcome(5, 4, 0, True)


def test_the_time_is_looked_at_before_every_batch(root: Path) -> None:
    """Three unused batches on one page, and time for two of them."""
    for _ in range(3):
        _leave(root)
    deleted: list[str] = []

    class Slow(UploadStorage):
        def delete_batch(self, scope: UploadScope, batch: str) -> UploadDeleteOutcome:
            deleted.append(batch)
            return super().delete_batch(scope, batch)

    outcome = _sweep(
        root,
        storage=Slow(root),
        timer=lambda: 100.0 * len(deleted),
        time_budget=timedelta(seconds=200),
    )

    assert (outcome.deleted, outcome.complete, len(_left(root))) == (2, False, 1)
    assert _sweep(root) == SweepOutcome(1, 1, 0, True)


def test_a_listing_that_fails_is_one_failure_and_the_other_namespace_goes_on(root: Path) -> None:
    _leave(root)
    _leave(root, space=OTHER)
    (root / SPACE / "Not Canonical").mkdir(mode=0o700)

    outcome = _sweep(root, spaces=(SPACE, OTHER))

    assert outcome == SweepOutcome(seen=1, deleted=1, failed=1, complete=False)


def test_nothing_is_deleted_when_the_references_cannot_be_read(root: Path) -> None:
    kept = [_leave(root) for _ in range(3)]

    def broken(_: Collection[str]) -> Collection[str]:
        raise LookupError("the caller's own")

    with pytest.raises(LookupError, match="the caller's own"):
        _sweep(root, broken)

    assert _left(root) == _batches(*kept)


def test_references_are_not_asked_for_without_a_batch(root: Path) -> None:
    references = _References()

    assert _sweep(root, references) == SweepOutcome(0, 0, 0, True)
    assert references.asked == []


@pytest.mark.parametrize(
    "bounds",
    [
        {"minimum_age": timedelta(hours=24) - timedelta(microseconds=1)},
        {"max_deletes": 0},
        {"page_size": 0},
        {"page_size": 1001},
        {"time_budget": timedelta()},
    ],
    ids=str,
)
def test_bounds_that_make_no_sense_are_refused(bounds: dict[str, Any]) -> None:
    with pytest.raises(UploadValidationError):
        SweepPolicy(**bounds)
