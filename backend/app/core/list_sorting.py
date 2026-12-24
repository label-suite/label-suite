"""The one way lists are sorted (issue #1370; spec 03-01 §表頭排序, system-design §比較的順序).

A list names what it can be sorted by, how a row's value is read, and what decides between rows
alike: every other column that is seen, in an order and direction of its own. ``ListSorting``
sorts rows in memory and is meant for up to 5,000 of them; ``sql_order`` gives a longer list the
same order in the database, for points in time, days, whole numbers and identifiers only.

What a user sends only ever picks one of the listed choices (Hard Rule 9). No value may come from
a column that is not shown: the protected ``id``, the order in the source file, an answer or the
split would show in the order (Hard Rule 6).
"""

import asyncio
import uuid
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, time, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import Date, Integer, Uuid
from sqlalchemy.sql.elements import ColumnElement, SQLCoreOperations

from app.core.db import UtcDateTime
from app.core.text_order import SampleIdKey, TextKey

__all__ = [
    "DIRECT_ROWS",
    "ListSorting",
    "SortColumn",
    "SortKey",
    "SortValue",
    "SqlKey",
    "sql_order",
]

type SortValue = TextKey | SampleIdKey | int | float | Decimal | date | time | timedelta | uuid.UUID
"""What rows are compared by. A plain text is none: it needs a key of ``text_order`` first."""

DIRECT_ROWS = 5_000
"""How many rows are sorted on the event loop; it stops for less than 100 ms then (D1)."""

_SORTED_ALIKE = (UtcDateTime, Date, Integer, Uuid)
"""The types whose stored values both databases sort as Python does.

A plain ``DateTime`` or ``Time`` is none: SQLite drops the offset and PostgreSQL does not. Nor is
a number with a fraction: NaN is no value in SQLite and the largest one in PostgreSQL. Durations
are stored as whole milliseconds.
"""


@dataclass(frozen=True, slots=True)
class SortColumn[R]:
    """A column that can be chosen; the direction comes with the choice.

    Attributes:
        value: Reads the value of a row, or ``None`` when it has none.
        group: Numbers the rows whose values are in different units and are never compared; a
            lower group comes first in both directions. ``None`` when there is one unit.
    """

    value: Callable[[R], SortValue | None]
    group: Callable[[R], int] | None = None


@dataclass(frozen=True, slots=True)
class SortKey[R]:
    """One thing that decides between rows alike, always in the same direction.

    Attributes:
        value: Reads the value of a row, or ``None``, which comes last in both directions.
        descending: Whether the larger one comes first.
    """

    value: Callable[[R], SortValue | None]
    descending: bool = False


class ListSorting[R]:
    """The order of one list, made once as a constant of its module.

    Args:
        choices: Every value the list's ``sort`` parameter takes: ``<column>.asc`` and
            ``<column>.desc`` of each column.
        columns: The columns that can be chosen, by the name they have in ``choices``.
        ties: Every other column that is seen, in the order they decide. A text is in it twice:
            its ``text_key``, and after all the others its ``exact_key``.
        row_id: Reads the random identifier of a row, which decides only between rows that show
            the same.
        pinned: Whether a row stays at the top in both directions.

    Raises:
        ValueError: ``choices`` are not both directions of each column once.
    """

    def __init__(
        self,
        choices: Sequence[str],
        columns: Mapping[str, SortColumn[R]],
        ties: Sequence[SortKey[R]],
        *,
        row_id: Callable[[R], uuid.UUID],
        pinned: Callable[[R], bool] | None = None,
    ) -> None:
        self._orders = {
            f"{name}.{way}": (column, way == "desc")
            for name, column in columns.items()
            for way in ("asc", "desc")
        }
        if not choices or sorted(choices) != sorted(self._orders):
            raise ValueError(f"the choices {choices!r} are not both ways of {list(columns)!r}")
        self.choices = tuple(choices)
        self._ties = tuple(ties)
        self._row_id = row_id
        self._pinned = pinned

    async def sort(self, rows: Iterable[R], choice: str) -> list[R]:
        """Return the rows in order, in a new list.

        The order is: pinned rows, rows with a value before those without, the lower group, the
        value in the chosen direction, each tie in its own, and the identifier.

        More than ``DIRECT_ROWS`` rows are sorted in a thread, so that a list that grew does not
        stop every other request. What reads a row's value must therefore not touch the session.

        Raises:
            ValueError: The choice is not listed, or a value is NaN, which has no place in any
                order. Both are faults of the program.
        """
        if choice not in self._orders:
            raise ValueError("the order asked for is not one of the choices")
        given = list(rows)
        if len(given) > DIRECT_ROWS:
            return await asyncio.to_thread(self._sorted, given, choice)
        return self._sorted(given, choice)

    def _sorted(self, rows: list[R], choice: str) -> list[R]:
        column, is_descending = self._orders[choice]
        # A sort keeps rows alike as they are, so what decides last goes first.
        ordered = sorted(rows, key=self._row_id)
        for tie in reversed(self._ties):
            ordered = _by_value(ordered, tie.value, is_descending=tie.descending)
        chosen = [(row, column.value(row)) for row in ordered]
        chosen = _by_value(chosen, lambda pair: pair[1], is_descending=is_descending)

        def place(pair: tuple[R, SortValue | None]) -> tuple[bool, bool, int]:
            row, value = pair
            return (
                self._pinned is None or not self._pinned(row),
                value is None,
                0 if column.group is None else column.group(row),
            )

        return [row for row, _ in sorted(chosen, key=place)]


def _by_value[R](
    rows: list[R], value: Callable[[R], SortValue | None], *, is_descending: bool
) -> list[R]:
    """Sort by one value; rows without one are last, whatever the direction."""

    def key(row: R) -> tuple[bool, Any]:
        found = value(row)
        if found != found:  # noqa: PLR0124 - only NaN differs from itself
            raise ValueError("NaN cannot be sorted; a row without a value has None")
        return ((found is not None) is is_descending, found)

    return sorted(rows, key=key, reverse=is_descending)


@dataclass(frozen=True, slots=True)
class SqlKey:
    """One thing the database sorts by.

    Attributes:
        value: A column, or an expression of a known type such as a place by ``CASE``.
        descending: Whether the larger one comes first.
    """

    value: SQLCoreOperations[Any]
    descending: bool = False


def _checked(value: SQLCoreOperations[Any]) -> SQLCoreOperations[Any]:
    """Return the expression when both databases sort its type alike."""
    kind = getattr(value, "type", None)
    if not isinstance(kind, _SORTED_ALIKE):
        raise TypeError(f"a value of type {kind!r} cannot be sorted by the database")
    return value


def sql_order(
    key: SqlKey, ties: Sequence[SqlKey], row_id: SQLCoreOperations[uuid.UUID]
) -> list[ColumnElement[Any]]:
    """Return the ``ORDER BY`` of a list the database sorts, as ``ListSorting`` would.

    Args:
        key: What was chosen, with the chosen direction.
        ties: What decides between rows alike, each in its own direction.
        row_id: The identifier of the row.

    Returns:
        Each value with rows without one last, then the identifier from low to high.

    Raises:
        TypeError: One of them is no ``UtcDateTime``, day, whole number or identifier, or of no
            known type. A text is never sorted by a database: a list that needs one either
            sorts in memory or stores a key.
    """
    order = []
    for each in (key, *ties):
        value = _checked(each.value)
        order.append((value.desc() if each.descending else value.asc()).nulls_last())
    return [*order, _checked(row_id).asc()]
