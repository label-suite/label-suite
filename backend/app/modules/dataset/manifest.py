"""The stored form of a file's classification (``classification_manifest``).

It names the columns of every kind, so nobody outside the import reads it. It is checked again
when a version is sealed: the four kinds must still be complete and share no column.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.modules.dataset.classification import FileClassification

__all__ = ["MANIFEST_VERSION", "StoredClassification", "read_manifest", "write_manifest"]

MANIFEST_VERSION = 1

_LISTS = ("public", "answer", "other", "moved_to_other")


@dataclass(frozen=True)
class StoredClassification:
    """A classification as stored.

    Attributes:
        columns: The four kinds.
        moved_to_other: The columns of ``columns.other`` that were public when imported and
            moved while the version was a draft, oldest first.
    """

    columns: FileClassification
    moved_to_other: tuple[str, ...] = field(default=(), repr=False)


def write_manifest(stored: StoredClassification) -> dict[str, Any]:
    """Return the JSON object to store."""
    columns = stored.columns
    return {
        "manifest_version": MANIFEST_VERSION,
        "public": list(columns.public),
        "answer": list(columns.answer),
        "split": columns.split[0] if columns.split else None,
        "other": list(columns.other),
        "moved_to_other": list(stored.moved_to_other),
    }


def _names(value: object) -> tuple[str, ...] | None:
    if not isinstance(value, Sequence) or isinstance(value, str):
        return None
    names = tuple(name for name in value if isinstance(name, str))
    return names if len(names) == len(value) else None


def read_manifest(manifest: Mapping[str, Any]) -> StoredClassification | None:
    """Return the stored classification, or ``None`` when it is not a valid one.

    Args:
        manifest: What ``classification_manifest`` holds.

    Returns:
        ``None`` for another version, another shape, a column in two kinds or twice in one,
        or a moved column that is not among the other protected ones.
    """
    if set(manifest) != {"manifest_version", "split", *_LISTS}:
        return None
    if manifest["manifest_version"] != MANIFEST_VERSION:
        return None
    split = manifest["split"]
    lists = [_names(manifest[key]) for key in _LISTS]
    if not (split is None or isinstance(split, str)):
        return None
    public, answer, other, moved = lists
    if public is None or answer is None or other is None or moved is None:
        return None
    columns = FileClassification(public, answer, () if split is None else (split,), other)
    named = columns.names()
    if len(set(named)) != len(named) or not set(moved) <= set(other):
        return None
    return StoredClassification(columns, moved)
