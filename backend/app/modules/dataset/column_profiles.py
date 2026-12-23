"""What the browser would say of a public column, worked out on the platform (#1200).

The page profiles a file while it reads it (``field-profile.ts``, ``record-views.ts``). An
imported file is gone from the browser, so an edit gets the same answers from here; ``profile``
in ``tests/contracts/dataset_reading_cases.json`` holds both sides to them. The caller passes
the public part of a record only. No name, value or identifier is part of a ``repr``.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Literal

from app.modules.dataset.reading_rules import is_answer, is_missing

__all__ = [
    "FIELD_NAME_MAX_UNITS",
    "MISSING_RECORDS_MAX",
    "RECORD_ID_MAX_LENGTH",
    "THREAD_FIELDS_MAX",
    "ColumnProfile",
    "ColumnProfiler",
    "MissingRecord",
    "ThreadColumn",
    "ThreadField",
    "ValueType",
    "is_sendable",
    "thread_shape",
]

type ValueType = Literal["string", "number", "boolean", "array", "object"]

_TYPES: tuple[ValueType, ...] = ("string", "number", "boolean", "array", "object")
_TYPE_OF: dict[type, ValueType] = {
    str: "string",
    float: "number",
    int: "number",
    bool: "boolean",
    list: "array",
    dict: "object",
}

MISSING_RECORDS_MAX = 3
"""How many records without a value a column names; the count is always exact."""
RECORD_ID_MAX_LENGTH = 200
"""The most code points of a record's ``id`` that are told."""
THREAD_FIELDS_MAX = 100
"""The most fields described of the objects in one column (``TURN_KEYS_MAX``)."""
FIELD_NAME_MAX_UNITS = 200
"""The most UTF-16 units of the name of a described field (``KEY_NAME_MAX``)."""

_ID = "id"


@dataclass(frozen=True)
class MissingRecord:
    """One record without a value: where it is, and its ``id`` when that may be told.

    ``is_empty_list`` says that the value is ``[]`` and not nothing at all.
    """

    source_ordinal: int
    row_no: int
    record_id: str | None = field(repr=False)
    is_empty_list: bool


@dataclass(frozen=True)
class ColumnProfile:
    """What all records have in one column.

    Attributes:
        name: The column.
        types: The kinds of its values, each once; none when every value is missing.
        present_count: Records with a value.
        missing_count: Records without one, those that do not have the column included.
        empty_list_count: How many of those have an empty list, which is a value when the column
            is an answer (``is_answer``).
        missing_records: The first of those, at most ``MISSING_RECORDS_MAX``.
    """

    name: str = field(repr=False)
    types: tuple[ValueType, ...]
    present_count: int
    missing_count: int
    empty_list_count: int
    missing_records: tuple[MissingRecord, ...]


@dataclass(frozen=True)
class ThreadField:
    """What one field is over all objects of a column in one record; never a value.

    Attributes:
        name: The field.
        is_text: A text in every object.
        is_turn_id: A text or a number in every object.
        is_scalar: A text, a number, ``null`` or nothing in every object.
        is_filled: More than ``null`` or an empty text in some object.
    """

    name: str = field(repr=False)
    is_text: bool
    is_turn_id: bool
    is_scalar: bool
    is_filled: bool


@dataclass(frozen=True)
class ThreadColumn:
    """One column of a record: the fields of its objects, or ``None`` when it is no such list."""

    name: str = field(repr=False)
    fields: tuple[ThreadField, ...] | None


def is_sendable(text: str) -> bool:
    """Return whether a text can be sent and stored: no NUL and no lone surrogate."""
    return "\x00" not in text and not any("\ud800" <= char <= "\udfff" for char in text)


def _record_id(
    names: Sequence[str], values: Sequence[object], members: Sequence[str]
) -> str | None:
    """Return the ``id`` of a record as text, a number as the file wrote it."""
    if _ID not in names:
        return None
    index = names.index(_ID)
    value = values[index]
    if isinstance(value, bool):
        return None
    if isinstance(value, int | float):
        return members[index].rsplit(":", 1)[1].strip()[:RECORD_ID_MAX_LENGTH]
    if not isinstance(value, str) or is_missing(value):
        return None
    told = value[:RECORD_ID_MAX_LENGTH]
    return told if is_sendable(told) else None


class _Tally:
    __slots__ = ("empty_lists", "missing", "name", "present", "records", "types")

    def __init__(self, name: str) -> None:
        self.name = name
        self.present = 0
        self.missing = 0
        self.empty_lists = 0
        self.types: set[ValueType] = set()
        self.records: list[MissingRecord] = []


class ColumnProfiler:
    """Counts the values of some columns, one record after the other.

    Args:
        columns: The columns to profile, all of them public. The ``id`` of a record is told
            only when it is one of them.
    """

    def __init__(self, columns: Sequence[str]) -> None:
        self._tallies = [_Tally(name) for name in columns]
        self._tells_id = _ID in columns

    def add(
        self,
        source_ordinal: int,
        row_no: int,
        names: Sequence[str],
        values: Sequence[object],
        members: Sequence[str],
    ) -> None:
        """Count one record.

        Args:
            source_ordinal: The source order of its file, from 1.
            row_no: Its position in the file, from 1.
            names: The columns it has.
            values: Their decoded values.
            members: Their text in the file, ``"id": 1``.
        """
        record = dict(zip(names, values, strict=True))
        for tally in self._tallies:
            value = record.get(tally.name)
            if not is_missing(value):
                tally.present += 1
                tally.types.add(_TYPE_OF[type(value)])
                continue
            tally.missing += 1
            empty_list = is_answer(value)
            tally.empty_lists += empty_list
            if len(tally.records) < MISSING_RECORDS_MAX:
                told = _record_id(names, values, members) if self._tells_id else None
                tally.records.append(MissingRecord(source_ordinal, row_no, told, empty_list))

    def profiles(self) -> tuple[ColumnProfile, ...]:
        """Return the profile of every column, in the order they were given."""
        return tuple(
            ColumnProfile(
                name=tally.name,
                types=tuple(kind for kind in _TYPES if kind in tally.types),
                present_count=tally.present,
                missing_count=tally.missing,
                empty_list_count=tally.empty_lists,
                missing_records=tuple(tally.records),
            )
            for tally in self._tallies
        )


def _field_names(objects: Sequence[dict[str, object]]) -> list[str]:
    names: dict[str, None] = {}
    for item in objects:
        for name in item:
            if len(names) >= THREAD_FIELDS_MAX:
                return list(names)
            if len(name) + sum(char > "￿" for char in name) <= FIELD_NAME_MAX_UNITS:
                names[name] = None
    return list(names)


def _is_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _thread_field(name: str, objects: Sequence[dict[str, object]]) -> ThreadField:
    absent = any(name not in item for item in objects)
    values = [item[name] for item in objects if name in item]
    return ThreadField(
        name=name,
        is_text=not absent and all(isinstance(value, str) for value in values),
        is_turn_id=not absent
        and all(isinstance(value, str) or _is_number(value) for value in values),
        is_scalar=all(
            value is None or isinstance(value, str) or _is_number(value) for value in values
        ),
        is_filled=any(value is not None and value != "" for value in values),
    )


def _thread_fields(value: object) -> tuple[ThreadField, ...] | None:
    if not isinstance(value, list) or not value:
        return None
    objects = [item for item in value if isinstance(item, dict)]
    if len(objects) != len(value):
        return None
    return tuple(_thread_field(name, objects) for name in _field_names(objects))


def thread_shape(names: Sequence[str], values: Sequence[object]) -> tuple[ThreadColumn, ...]:
    """Return what the detection of a conversation needs of one record.

    Args:
        names: The columns the record has, all of them public.
        values: Their decoded values.

    Returns:
        Each column that is not ``null``, in the order given.
    """
    return tuple(
        ThreadColumn(name, _thread_fields(value))
        for name, value in zip(names, values, strict=True)
        if value is not None
    )
