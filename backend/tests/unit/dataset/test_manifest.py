"""The stored form of a classification: what is written reads back, and damage is noticed."""

from typing import Any

import pytest

from app.modules.dataset.classification import FileClassification
from app.modules.dataset.manifest import StoredClassification, read_manifest, write_manifest

STORED = StoredClassification(
    FileClassification(("text", "id"), ("gold",), ("split",), ("name", "note")), ("note",)
)
VALID = write_manifest(STORED)


@pytest.mark.parametrize(
    "stored",
    [
        STORED,
        StoredClassification(FileClassification()),
        StoredClassification(FileClassification(public=("\x00", "\ud800", ""))),
    ],
)
def test_a_classification_reads_back(stored: StoredClassification) -> None:
    assert read_manifest(write_manifest(stored)) == stored


@pytest.mark.parametrize(
    "change",
    [
        {"manifest_version": 2},
        {"public": ["text", "gold"]},
        {"public": ["text", "text"]},
        {"public": "text"},
        {"public": [1]},
        {"answer": None},
        {"split": ["split"]},
        {"split": "text"},
        {"moved_to_other": ["text"]},
        {"extra": []},
    ],
    ids=str,
)
def test_a_damaged_manifest_is_none(change: dict[str, Any]) -> None:
    assert read_manifest({**VALID, **change}) is None
    assert read_manifest({key: value for key, value in VALID.items() if key != "other"}) is None


def test_the_columns_stay_out_of_the_repr() -> None:
    assert "gold" not in repr(STORED) and "note" not in repr(STORED)
