"""The order every sortable list shares (#1370; specs list-sorting, design D2 and D4).

Every expected order is written out; nothing here asks the program for it.
"""

import random
import threading
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, replace
from datetime import UTC, date, datetime
from typing import Any

import pytest
from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Column,
    Date,
    DateTime,
    Enum,
    Float,
    Integer,
    Interval,
    LargeBinary,
    MetaData,
    Numeric,
    Select,
    String,
    Table,
    Time,
    Uuid,
    case,
    func,
    literal,
    literal_column,
    select,
    text,
)
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.sql.elements import ColumnElement

from app.core.db import UtcDateTime
from app.core.list_sorting import ListSorting, SortColumn, SortKey, SqlKey, sql_order
from app.core.text_order import exact_key, text_key


@dataclass(frozen=True)
class Row:
    """One row of a made-up list."""

    name: str = "same"
    number: float | None = None
    day: date | None = None
    group: int = 0
    is_leader: bool = False
    row_id: uuid.UUID = uuid.UUID(int=0)


def _row_id(row: Row) -> uuid.UUID:
    return row.row_id


NAME = SortColumn[Row](lambda row: text_key(row.name))
NUMBER = SortColumn[Row](lambda row: row.number)
DAY = SortColumn[Row](lambda row: row.day)
NEW_FIRST = SortKey[Row](lambda row: row.day, descending=True)
BY_NUMBER = SortKey[Row](lambda row: row.number)
EXACTLY = SortKey[Row](lambda row: exact_key(row.name))


def _by_name(*ties: SortKey[Row], **more: Any) -> ListSorting[Row]:
    return ListSorting(("name.asc", "name.desc"), {"name": NAME}, ties, row_id=_row_id, **more)


def _by_number(**more: Any) -> ListSorting[Row]:
    choices = ("number.asc", "number.desc")
    return ListSorting(choices, {"number": NUMBER}, (NEW_FIRST,), row_id=_row_id, **more)


async def _always(sorting: ListSorting[Row], rows: Sequence[Row], choice: str) -> list[Row]:
    """Sort the rows from many orders and return the one order they all get."""
    chance = random.Random(1370)  # noqa: S311 - only another order of made-up rows
    first = await sorting.sort(rows, choice)
    for _ in range(20):
        assert await sorting.sort(chance.sample(rows, len(rows)), choice) == first
    return first


async def test_rows_without_a_value_are_last_in_both_directions() -> None:
    """Scenario: 沒有值的列排最後."""
    values = (3, None, 1, None, 2)
    rows = [Row(number=value, row_id=uuid.UUID(int=9 - at)) for at, value in enumerate(values)]

    up = await _always(_by_number(), rows, "number.asc")
    down = await _always(_by_number(), rows, "number.desc")

    assert [row.number for row in up] == [1, 2, 3, None, None]
    assert [row.number for row in down] == [3, 2, 1, None, None]
    assert [row.row_id.int for row in up[3:]] == [row.row_id.int for row in down[3:]] == [6, 8]


async def test_values_of_two_units_are_not_compared() -> None:
    """Scenario: 不同單位的值分組後才比."""
    rows = [Row("甲", 20), Row("乙", 12), Row("丙"), Row("丁", 5, group=1)]
    grouped = SortColumn[Row](lambda row: row.number, group=lambda row: row.group)
    sorting = ListSorting[Row](("speed.asc", "speed.desc"), {"speed": grouped}, (), row_id=_row_id)

    names = [
        "".join(r.name for r in await _always(sorting, rows, f"speed.{w}")) for w in ("asc", "desc")
    ]

    assert names == ["乙甲丁丙", "甲乙丁丙"]


async def test_pinned_rows_do_not_move() -> None:
    """Scenario: 固定在最前面的列不隨方向移動."""
    rows = [Row("王柏翰"), Row("陳艾美", is_leader=True), Row("丁語彤")]
    sorting = _by_name(pinned=lambda row: row.is_leader)

    assert [r.name for r in await _always(sorting, rows, "name.asc")] == [
        "陳艾美",
        "丁語彤",
        "王柏翰",
    ]
    assert [r.name for r in await _always(sorting, rows, "name.desc")] == [
        "陳艾美",
        "王柏翰",
        "丁語彤",
    ]


async def test_pinned_rows_without_a_value_are_still_first() -> None:
    leaders = [Row("b", is_leader=True), Row("a", 9, is_leader=True), Row("c", 1, is_leader=True)]
    sorting = _by_number(pinned=lambda row: row.is_leader)

    assert [r.name for r in await _always(sorting, [*leaders, Row("d", 5)], "number.asc")] == [
        *"cabd"
    ]
    assert [r.name for r in await _always(sorting, [*leaders, Row("d", 5)], "number.desc")] == [
        *"acbd"
    ]


@pytest.mark.parametrize("choice", ["name.asc", "name.desc"])
async def test_ties_keep_their_own_direction(choice: str) -> None:
    """Scenario: 同分時依看得到的欄位; each tie its own way, and nothing for a value is last."""
    rows = [
        Row(day=date(2026, 12, 1), number=2),
        Row(day=date(2026, 12, 3)),
        Row(day=date(2026, 12, 2), number=1),
        Row(day=None, number=0),
        Row(day=date(2026, 12, 3), number=7),
        Row(day=date(2026, 12, 3), number=5),
    ]

    in_order = await _always(_by_name(NEW_FIRST, BY_NUMBER), rows, choice)

    assert [(row.day.day if row.day else None, row.number) for row in in_order] == [
        (3, 5),
        (3, 7),
        (3, None),
        (2, 1),
        (1, 2),
        (None, 0),
    ]


@pytest.mark.parametrize(
    ("first", "second"),
    [
        (Row("Alpha"), Row("alpha")),
        (Row(number=1), Row(number=2)),
        (Row(number=1), Row()),
    ],
)
@pytest.mark.parametrize("choice", ["name.asc", "name.desc"])
async def test_rows_one_can_tell_apart_are_not_left_to_the_identifier(
    first: Row, second: Row, choice: str
) -> None:
    """Scenario: 看得出不同的列不由識別碼決定."""
    sorting = _by_name(BY_NUMBER, EXACTLY)
    low, high = uuid.UUID(int=1), uuid.UUID(int=2)

    for one, other in ((low, high), (high, low)):
        rows = [replace(second, row_id=other), replace(first, row_id=one)]
        assert [(r.name, r.number) for r in await _always(sorting, rows, choice)] == [
            (first.name, first.number),
            (second.name, second.number),
        ]


async def test_pages_hold_every_row_once() -> None:
    """Scenario: 換頁不重複也不漏掉: rows alike are in the order of their identifiers."""
    rows = [Row(row_id=uuid.UUID(int=number)) for number in range(25)]

    in_order = await _always(_by_name(), rows, "name.desc")

    assert [row.row_id.int for row in in_order[:20] + in_order[20:]] == list(range(25))


async def test_the_rows_given_are_not_moved() -> None:
    rows = [Row(number=2), Row(number=1)]

    await _by_number().sort(tuple(rows), "number.asc")
    await _by_number().sort(rows, "number.asc")

    assert rows == [Row(number=2), Row(number=1)]


@pytest.mark.parametrize(
    "choices",
    [
        ("name.asc",),
        ("name.asc", "name.desc", "status.asc"),
        ("name.asc", "name.desc", "number.asc", "number.desc"),
        ("name.asc", "name.asc", "name.desc"),
        ("name.asc", "name.down"),
        (),
    ],
)
def test_a_list_that_does_not_fit_its_columns_cannot_be_made(choices: tuple[str, ...]) -> None:
    """Scenario: 名單與能排的欄位對不上."""
    with pytest.raises(ValueError, match="choices"):
        ListSorting(choices, {"name": NAME}, (), row_id=_row_id)


@pytest.mark.parametrize("choice", ["number.asc", "name", "NAME.asc", "name.up", ""])
async def test_a_choice_that_is_not_listed_is_a_fault(choice: str) -> None:
    with pytest.raises(ValueError, match="not one of the choices"):
        await _by_name().sort([], choice)


async def test_a_value_that_is_no_number_is_a_fault() -> None:
    nan = float("nan")

    with pytest.raises(ValueError, match="NaN"):
        await _by_number().sort([Row(number=nan)], "number.asc")
    with pytest.raises(ValueError, match="NaN"):
        await _by_name(BY_NUMBER).sort([Row(number=nan)], "name.asc")


async def test_a_list_beyond_the_limit_is_sorted_in_a_thread() -> None:
    """Up to 5,000 rows do not stop the other requests for long; one more leaves the loop."""
    threads = set()

    def number(row: Row) -> float | None:
        threads.add(threading.get_ident())
        return row.number

    sorting = ListSorting[Row](
        ("number.asc", "number.desc"), {"number": SortColumn(number)}, (), row_id=_row_id
    )
    rows = [Row(number=each) for each in range(5_001, 0, -1)]
    here = {threading.get_ident()}

    assert [row.number for row in await sorting.sort(rows[1:], "number.asc")] == [*range(1, 5_001)]
    assert threads == here
    threads.clear()
    assert [row.number for row in await sorting.sort(rows, "number.asc")] == [*range(1, 5_002)]
    assert threads.isdisjoint(here)


# --- 由資料庫排 -----------------------------------------------------------------------------

ITEMS = Table(
    "items",
    MetaData(),
    Column("id", Uuid, primary_key=True),
    Column("name", String),
    Column("kind", Enum("a", "b", name="kind")),
    Column("at", UtcDateTime),
    Column("day", Date),
    Column("hour", Time),
    Column("count", Integer),
    Column("share", Float),
    Column("price", Numeric),
    Column("payload", JSON),
    Column("flag", Boolean),
    Column("took", Interval),
    Column("raw", LargeBinary),
    Column("plain_at", DateTime),
    Column("zoned_at", DateTime(timezone=True)),
    Column("size", BigInteger),
)
at = ITEMS.c.at
GOOD: dict[str, Callable[[], ColumnElement[Any]]] = {
    "a date and time in a type of our own": lambda: at,
    "a day": lambda: ITEMS.c.day,
    "a whole number": lambda: ITEMS.c.count,
    "a larger whole number": lambda: ITEMS.c.size,
    "the latest of some": lambda: func.max(at),
    "an identifier": lambda: ITEMS.c.id,
    "a place by CASE": lambda: case((ITEMS.c.name == "a", 1), (ITEMS.c.name == "b", 2)),
    "a count": lambda: func.count(ITEMS.c.id),
}
BAD: dict[str, Callable[[], ColumnElement[Any]]] = {
    # SQLite drops the offset, PostgreSQL turns the time to UTC.
    "a date and time that may not be in UTC": lambda: ITEMS.c.plain_at,
    "a date and time with an offset": lambda: ITEMS.c.zoned_at,
    "a time": lambda: ITEMS.c.hour,
    "a duration": lambda: ITEMS.c.took,
    # NaN is nothing in SQLite and the largest number in PostgreSQL.
    "a number with a fraction": lambda: ITEMS.c.share,
    "a price": lambda: ITEMS.c.price,
    "an average": lambda: func.avg(ITEMS.c.count),
    "a text": lambda: ITEMS.c.name,
    "a text with a collation": lambda: ITEMS.c.name.collate("C"),
    "a choice": lambda: ITEMS.c.kind,
    "JSON": lambda: ITEMS.c.payload,
    "a member of JSON": lambda: ITEMS.c.payload["name"].as_string(),
    "yes or no": lambda: ITEMS.c.flag,
    "bytes": lambda: ITEMS.c.raw,
    "no known type": lambda: literal_column("name"),
    "a function without a type": lambda: func.something(ITEMS.c.count),
    "nothing": lambda: literal(None),
    "texts by CASE": lambda: case((ITEMS.c.count == 1, "a"), else_="b"),
}


@pytest.mark.parametrize("make", GOOD.values(), ids=GOOD.keys())
def test_dates_numbers_and_identifiers_may_be_sorted_by_a_database(
    make: Callable[[], ColumnElement[Any]],
) -> None:
    assert len(sql_order(SqlKey(make()), [SqlKey(make(), descending=True)], ITEMS.c.id)) == 3


@pytest.mark.parametrize("make", BAD.values(), ids=BAD.keys())
def test_anything_else_is_refused_before_there_is_a_query(
    make: Callable[[], ColumnElement[Any]],
) -> None:
    """Scenario: 要求資料庫排文字時失敗."""
    fine = SqlKey(ITEMS.c.count)

    with pytest.raises(TypeError, match="cannot be sorted by the database"):
        sql_order(SqlKey(make()), [fine], ITEMS.c.id)
    with pytest.raises(TypeError, match="cannot be sorted by the database"):
        sql_order(fine, [fine, SqlKey(make())], ITEMS.c.id)
    with pytest.raises(TypeError, match="cannot be sorted by the database"):
        sql_order(fine, [], make())


@pytest.mark.parametrize("dialect", [sqlite.dialect(), postgresql.dialect()])
def test_the_query_says_where_nothing_goes(dialect: Any) -> None:
    """The two databases put it at opposite ends when nobody says so."""
    query: Select[Any] = select(ITEMS.c.id).order_by(
        *sql_order(SqlKey(at, descending=True), [SqlKey(ITEMS.c.count)], ITEMS.c.id)
    )

    order = str(query.compile(dialect=dialect)).split("ORDER BY ")[1]

    assert order == "items.at DESC NULLS LAST, items.count ASC NULLS LAST, items.id ASC"


def test_a_raw_piece_of_sql_is_no_column() -> None:
    with pytest.raises(TypeError):
        sql_order(SqlKey(text("name")), [], ITEMS.c.id)  # type: ignore[arg-type]


async def test_times_and_identifiers_can_be_values() -> None:
    early, late = datetime(2026, 1, 1, tzinfo=UTC), datetime(2026, 1, 2, tzinfo=UTC)
    column = SortColumn[datetime](lambda each: each)
    sorting = ListSorting(("at.asc", "at.desc"), {"at": column}, (), row_id=lambda _: uuid.uuid4())

    assert await sorting.sort([late, early], "at.asc") == [early, late]
