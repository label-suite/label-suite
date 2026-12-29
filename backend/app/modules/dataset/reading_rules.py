"""The rules both sides follow when they read a source file (spec 03-02 §上傳資料集).

The browser reads a file on the New Task page and the platform reads it again; whatever is
decided here must give the browser's answer (``record-source.ts``, ``field-profile.ts``).
``tests/contracts/dataset_reading_cases.json`` runs both against one list of files. A change
of a rule here changes what a stored item means, so it needs a new ``PREPROCESSING_VERSION``.
"""

from collections.abc import Mapping, Sequence

from app.modules.dataset.value_sets import DeclaredSplit

__all__ = [
    "JS_WHITESPACE",
    "MAX_COLUMNS",
    "MAX_COLUMN_NAME_LENGTH",
    "MAX_FILES",
    "MAX_FILE_BYTES",
    "MAX_NESTING",
    "MAX_RECORDS",
    "MAX_RECORD_BYTES",
    "MAX_TOTAL_BYTES",
    "MIN_RECORDS",
    "PREPROCESSING_VERSION",
    "SPLIT_SPELLINGS",
    "is_answer",
    "is_missing",
    "record_path",
]

PREPROCESSING_VERSION = "dataset-reader/2"
"""Stored with every batch: which reading rules produced its items. Under ``/1`` an empty list
in an answer column was no answer (#1325)."""

MAX_FILES = 10
MAX_FILE_BYTES = 200 * 1024 * 1024
MAX_TOTAL_BYTES = 400 * 1024 * 1024
MAX_RECORDS = 200_000
"""The most records of all files together; only objects count, as on the page."""
MIN_RECORDS = 2
MAX_COLUMNS = 1_000
"""The most first-level columns of one file."""
MAX_COLUMN_NAME_LENGTH = 1_000
"""The most code points of a column name."""
MAX_RECORD_BYTES = 1024 * 1024
"""The most bytes one record takes in the source file."""
MAX_NESTING = 100
"""The deepest nesting of a record, counting the record itself as the first level."""

JS_WHITESPACE = (
    "\t\n\u000b\u000c\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008"
    "\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
)
"""What JavaScript's ``trim()`` removes. ``str.strip()`` without it removes another set: it
takes ``U+001C`` to ``U+001F`` and ``U+0085`` too, and leaves ``U+FEFF``."""

SPLIT_SPELLINGS: Mapping[str, DeclaredSplit] = {
    "訓練": "train",
    "train": "train",
    "驗證": "validation",
    "validation": "validation",
    "測試": "test",
    "test": "test",
}
"""The six accepted spellings of a declared split, compared character by character."""


def is_missing(value: object) -> bool:
    """Return whether a decoded JSON value counts as missing.

    ``None``, a blank string, an empty array and an empty object are missing; ``0`` and
    ``False`` are values. A column the record does not have is missing as well, which the
    caller knows.
    """
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip(JS_WHITESPACE)
    return isinstance(value, list | dict) and not value


def is_answer(value: object) -> bool:
    """Return whether the value of an answer column is a ground-truth answer.

    Everything that is not missing is one, and so is an empty list: it says that there is
    nothing to annotate in the record (spec 05-03 Q30). An empty object stays missing.
    """
    return isinstance(value, list) or not is_missing(value)


def record_path(source: Sequence[str | int]) -> str:
    """Return where the records are: ``$`` for the root, else an RFC 6901 pointer.

    Args:
        source: The keys and list positions from the root to the record list.
    """
    if not source:
        return "$"
    return "".join(f"/{str(step).replace('~', '~0').replace('/', '~1')}" for step in source)
