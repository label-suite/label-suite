"""A counting, reordering and failing wrapper of ``os.scandir`` for listing tests.

``UploadListing`` takes it through its ``scan_directory`` constructor argument, so tests
observe or disturb directory reads at the filesystem boundary without patching ``app``.
"""

import hashlib
import os
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from os import DirEntry
from pathlib import Path

Order = Callable[[list[DirEntry[str]]], list[DirEntry[str]]]


def keep(entries: list[DirEntry[str]]) -> list[DirEntry[str]]:
    return entries


def reverse(entries: list[DirEntry[str]]) -> list[DirEntry[str]]:
    return entries[::-1]


def shuffle(entries: list[DirEntry[str]]) -> list[DirEntry[str]]:
    # A fixed-seed permutation: order by a salted digest of each name.
    return sorted(entries, key=lambda entry: hashlib.sha256(f"930:{entry.name}".encode()).digest())


class Scanner:
    """Wrap ``os.scandir`` to count entries, reorder them, or fail chosen directories."""

    def __init__(self, order: Order = keep) -> None:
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
