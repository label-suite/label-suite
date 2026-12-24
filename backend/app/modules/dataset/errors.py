"""Errors of the dataset module.

The module has no endpoint, so none of them is an ``AppError``: the caller turns them into its
own response. None carries a column name, a file name or a value, not even for a log.
"""

import uuid
from collections.abc import Sequence
from typing import Literal

from app.modules.dataset.classification import DatasetProblem

__all__ = [
    "DatasetVersionGoneError",
    "DatasetContentLeftError",
    "DatasetDraftError",
    "DatasetImportRefusedError",
    "DatasetNotSealableError",
    "DraftErrorReason",
    "NotSealableReason",
]


class DatasetImportRefusedError(Exception):
    """The files or their declarations break a rule; nothing was stored.

    Attributes:
        problems: Every problem found, in the order they are to be reported.
        item_count: How many records the files hold, or ``None`` when they could not all be
            counted.
    """

    def __init__(self, problems: Sequence[DatasetProblem], item_count: int | None = None) -> None:
        super().__init__("the dataset import was refused")
        self.problems = tuple(problems)
        self.item_count = item_count


type NotSealableReason = Literal[
    "source_order", "classification", "review", "digests", "item_count", "private_count"
]


class DatasetNotSealableError(Exception):
    """A draft is not complete, so it stays a draft; the caller rolls back.

    Attributes:
        reason: The first check that failed.
    """

    def __init__(self, reason: NotSealableReason) -> None:
        super().__init__(f"the dataset version cannot be sealed: {reason}")
        self.reason = reason


type DraftErrorReason = Literal[
    "not_a_draft", "not_sealed", "draft_exists", "unknown_source", "reupload_required", "in_use"
]


class DatasetDraftError(Exception):
    """A change of a draft, or a new draft, is not allowed; the caller rolls back.

    Attributes:
        reason: ``not_a_draft`` (sealed meanwhile, or gone), ``not_sealed`` (a successor needs
            a sealed parent), ``draft_exists`` (one draft per dataset), ``unknown_source`` (no
            such source order), ``reupload_required`` (only a public column can become
            protected without the file) or ``in_use`` (a round refers to an item).
    """

    def __init__(self, reason: DraftErrorReason) -> None:
        super().__init__(f"the dataset draft cannot be changed: {reason}")
        self.reason = reason


class DatasetContentLeftError(Exception):
    """A version that was to lose its content still has some; the caller rolls back."""

    def __init__(self) -> None:
        super().__init__("something of the dataset version is left")


class DatasetVersionGoneError(Exception):
    """A version lost its content while it was read; nothing that was read may be used.

    Attributes:
        version_id: The version.
    """

    def __init__(self, version_id: uuid.UUID) -> None:
        super().__init__("the dataset version has no content any more")
        self.version_id = version_id
