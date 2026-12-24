"""Closed value sets that the dataset tables and the import rules share.

The CHECK constraints of the models are built from these tuples, and the reading and
classification rules use the same ones, so a value cannot pass one and fail the other. A
change here needs a migration
(``tests/unit/test_check_constraints_match_migrations.py``).
"""

from typing import Literal

__all__ = [
    "DATASET_VERSION_STATES",
    "DECLARED_SPLITS",
    "REVIEW_OUTCOMES",
    "DatasetVersionState",
    "DeclaredSplit",
    "ReviewOutcome",
]

type DatasetVersionState = Literal["draft", "sealed", "content_deleted"]
type DeclaredSplit = Literal["train", "validation", "test"]
type ReviewOutcome = Literal[
    "no_sensitive_content", "sensitive_fields_protected", "deidentified_before_upload"
]

DATASET_VERSION_STATES: tuple[DatasetVersionState, ...] = ("draft", "sealed", "content_deleted")
"""States of a dataset version. It only goes forward: a draft is sealed, and a sealed version that
was replaced and never used by a run loses its content."""

DECLARED_SPLITS: tuple[DeclaredSplit, ...] = ("train", "validation", "test")
"""Splits a source file may declare for a record, after the spellings are normalised."""

REVIEW_OUTCOMES: tuple[ReviewOutcome, ...] = (
    "no_sensitive_content",
    "sensitive_fields_protected",
    "deidentified_before_upload",
)
"""Outcomes of the personal data review that every source file needs."""
