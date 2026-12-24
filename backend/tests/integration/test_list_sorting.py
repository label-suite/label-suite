"""Sorting from the parameter to the page, the same on both databases (#1370, design D5 and D6).

Every expected order is written out, and both databases are held to the same one.
"""

import itertools
import random
import uuid
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import BigInteger, Column, Date, MetaData, Table, Uuid, select
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import UtcDateTime
from app.core.list_sorting import ListSorting, SortColumn, SortKey, SqlKey, sql_order
from app.main import create_app
from tests.conftest import make_test_settings
from tests.support.leak_scan import sent_statements
from tests.support.sorted_list import ITEMS, PATH, Item, add_items, read_page, sorted_list

pytestmark = pytest.mark.integration

CHOICES = ("name.asc", "name.desc", "created_at.asc", "created_at.desc")


@pytest.fixture
async def listed(app: FastAPI, db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Serve the list and yield an engine to write its rows with."""
    async with sorted_list(app, db_engine):
        yield db_engine


def _day(day: int) -> datetime:
    return datetime(2026, 12, day, 8, tzinfo=UTC)


def _mixed[T](values: Sequence[T], seed: int = 1370) -> list[T]:
    chance = random.Random(seed)  # noqa: S311 - only another order of made-up rows
    return chance.sample(values, len(values))


async def _names(client: httpx.AsyncClient, **params: Any) -> list[str]:
    items, _ = await read_page(client, limit=100, **params)
    return [item["name"] for item in items]


# --- 參數 -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "sort",
    ["status.asc", "name.up", "name", "NAME.asc", "name.asc,created_at.asc", "name.asc;--", ""],
)
async def test_an_order_that_is_not_listed_is_refused_before_any_query(
    client: httpx.AsyncClient, app: FastAPI, listed: AsyncEngine, sort: str
) -> None:
    """Scenario: 名單以外的排序被拒絕."""
    with sent_statements(app.state.engine.sync_engine) as sent:
        response = await client.get(PATH, params={"sort": sort})

    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "VALIDATION_FAILED"
    [error] = body["errors"]
    assert (error["location"], error["field"], error["code"]) == ("query", "sort", "literal_error")
    assert not [statement for statement in sent if ITEMS.name in statement]
    if not any(sort in choice for choice in CHOICES):
        assert sort not in response.text


async def test_the_default_order_is_used_when_none_is_asked_for(
    client: httpx.AsyncClient, listed: AsyncEngine
) -> None:
    """Scenario: 沒有帶排序時用預設."""
    await add_items(listed, [Item("b", _day(2)), Item("c", _day(3)), Item("n"), Item("a", _day(1))])

    assert await _names(client) == ["c", "b", "a", "n"]
    assert await _names(client, sort="created_at.desc") == ["c", "b", "a", "n"]
    assert await _names(client, sort="created_at.asc") == ["a", "b", "c", "n"]


async def test_the_product_has_no_such_list(listed: AsyncEngine, tmp_path: Path) -> None:
    paths = create_app(make_test_settings(tmp_path)).openapi()["paths"]

    assert paths
    assert not [path for path in paths if "probe" in path]


# --- 名稱 -----------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "expected",
    [
        ("2026", "Alpha", "beta", "丁", "王", "林", "陳"),
        ("Amy", "bob", "丁語彤", "林佳蓉", "陳思妤"),
        ("2026 評估", "Alpha", "丁類標記", "林業問答", "陳述分類"),
        ("amy@example.com", "Bob", "丁語彤"),
        ("-甲", "あ", "🙂", "10", "2", "eb", "éa", "f", "丁", "丁語彤", "陳", "々"),
    ],
)
async def test_names_have_the_written_order_on_either_database(
    client: httpx.AsyncClient, listed: AsyncEngine, expected: Sequence[str]
) -> None:
    """Scenario: 名稱在兩種資料庫上的順序相同."""
    await add_items(listed, [Item(name) for name in _mixed(expected)])

    assert await _names(client, sort="name.asc") == list(expected)
    assert await _names(client, sort="name.desc") == list(reversed(expected))


# --- 同分與換頁 -----------------------------------------------------------------------------


@pytest.mark.parametrize("sort", CHOICES)
async def test_rows_one_can_tell_apart_are_not_left_to_the_identifier(
    client: httpx.AsyncClient, listed: AsyncEngine, sort: str
) -> None:
    """Scenario: 看得出不同的列不由識別碼決定: a name's case, and the last column but one."""
    low, high = uuid.UUID(int=1), uuid.UUID(int=2)

    for one, other in ((low, high), (high, low)):
        await add_items(listed, [Item("alpha", id=other), Item("Alpha", id=one)])
        assert await _names(client, sort=sort) == ["Alpha", "alpha"]
        later, sooner = date(2026, 12, 9), date(2026, 12, 8)
        rows = [Item(due_on=sooner, amount=1, id=other), Item(due_on=later, amount=1, id=one)]
        await add_items(listed, rows)
        items, _ = await read_page(client, sort=sort)
        assert [item["id"] for item in items] == [str(one), str(other)]


@pytest.mark.parametrize("sort", CHOICES)
async def test_two_pages_hold_every_row_once(
    client: httpx.AsyncClient, app: FastAPI, listed: AsyncEngine, sort: str
) -> None:
    """Scenario: 換頁不重複也不漏掉; the count of statements does not grow with the page."""
    rows = [Item(created_at=_day(1), id=uuid.UUID(int=number)) for number in range(1, 26)]
    counts = set()

    for seed in range(3):
        await add_items(listed, _mixed(rows, seed))
        found: list[int] = []
        for offset in (0, 20):
            with sent_statements(app.state.engine.sync_engine) as sent:
                items, total = await read_page(client, sort=sort, limit=20, offset=offset)
            counts.add(len([statement for statement in sent if ITEMS.name in statement]))
            found += [uuid.UUID(item["id"]).int for item in items]
            assert total == 25
        assert found == list(range(1, 26))
    assert counts == {2}
    assert await read_page(client, sort=sort, offset=40) == ([], 25)


async def test_which_rows_are_a_test_set_does_not_show_in_the_order(
    client: httpx.AsyncClient, listed: AsyncEngine
) -> None:
    """Scenario: 只有測試集不同的資料順序相同."""
    plain = [
        Item(name, when, amount, id=uuid.UUID(int=number))
        for number, (name, when, amount) in enumerate(
            itertools.product(("same", "Same", "王"), (_day(1), None), (1, None)), start=1
        )
    ]
    told = []
    for tests in (set(), {1, 4, 5, 9, 12}, {2, 3, 7}):
        rows = [
            Item(r.name, r.created_at, r.amount, is_test=r.id.int in tests, id=r.id) for r in plain
        ]
        # A test set could also have been written first, or last.
        await add_items(listed, sorted(rows, key=lambda row: row.is_test))
        told.append([(await read_page(client, sort=sort, limit=100)) for sort in CHOICES])

    assert told[0] == told[1] == told[2]
    assert told[0][0][1] == 12


# --- 由資料庫排 -----------------------------------------------------------------------------

DATED = (
    # number, created_at, amount, due_on: alike in the first, then in the first two, and so on.
    (1, _day(2), 5, date(2026, 12, 1)),
    (2, _day(2), 5, date(2026, 12, 1)),
    (3, _day(2), 5, None),
    (4, _day(2), 7, date(2026, 12, 4)),
    (5, _day(2), None, date(2026, 12, 9)),
    (6, _day(1), None, None),
    (7, _day(3), 1, None),
    (8, None, 2, None),
    (9, None, 3, date(2026, 12, 2)),
    (10, None, None, None),
    (11, None, None, None),
)
ORDERS: dict[tuple[bool, bool, bool], list[int]] = {
    # created_at from high to low, then amount, then due_on: whether each goes down
    (False, True, False): [6, 4, 1, 2, 3, 5, 7, 9, 8, 10, 11],
    (True, True, False): [7, 4, 1, 2, 3, 5, 6, 9, 8, 10, 11],
    (False, False, True): [6, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11],
    (True, False, True): [7, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11],
}


@pytest.mark.parametrize(("ways", "expected"), ORDERS.items())
async def test_a_database_gives_the_order_the_program_gives(
    listed: AsyncEngine, ways: tuple[bool, bool, bool], expected: list[int]
) -> None:
    """Scenario: 由資料庫排時沒有值的列仍在最後."""
    c = ITEMS.c
    by_time, by_amount, by_day = ways
    rows = [
        Item(created_at=when, amount=amount, due_on=day, id=uuid.UUID(int=number))
        for number, when, amount, day in DATED
    ]
    await add_items(listed, _mixed(rows))
    order = sql_order(
        SqlKey(c.created_at, by_time), [SqlKey(c.amount, by_amount), SqlKey(c.due_on, by_day)], c.id
    )
    in_memory = ListSorting[Any](
        ("at.asc", "at.desc"),
        {"at": SortColumn(lambda row: row.created_at)},
        (
            SortKey(lambda row: row.amount, descending=by_amount),
            SortKey(lambda row: row.due_on, descending=by_day),
        ),
        row_id=lambda row: row.id,
    )

    async with listed.connect() as connection:
        by_database = [
            row.id.int for row in await connection.execute(select(c.id).order_by(*order))
        ]
        read = (await connection.execute(select(ITEMS))).all()

    assert by_database == expected
    in_order = await in_memory.sort(read, "at.desc" if by_time else "at.asc")
    assert [row.id.int for row in in_order] == expected


VALUES = Table(
    "probe_sorted_values",
    MetaData(),
    Column("id", Uuid, primary_key=True),
    Column("at", UtcDateTime),
    Column("day", Date),
    Column("size", BigInteger),
    Column("code", Uuid),
)
TAIPEI = timezone(timedelta(hours=8))
LOWEST_FIRST: dict[str, list[Any]] = {
    # By the clock on the wall these would be in another order.
    "at": [
        datetime(999, 12, 31, tzinfo=UTC),
        datetime(2026, 12, 9, 7, 30, tzinfo=TAIPEI),
        datetime(2026, 12, 9, 0, 0, tzinfo=UTC),
        datetime(2026, 12, 9, 0, 0, 0, 1, tzinfo=UTC),
        datetime(2026, 12, 9, 8, 0, 1, tzinfo=TAIPEI),
        datetime(2026, 12, 8, 20, 0, 2, tzinfo=timezone(timedelta(hours=-4, minutes=-30))),
    ],
    "day": [date(999, 1, 1), date(2025, 12, 31), date(2026, 2, 28), date(2026, 10, 1)],
    "size": [-(2**62), -10, -9, 0, 9, 10, 2**62],
    "code": [uuid.UUID(int=each) for each in (0, 9, 10, 2**127 - 1, 2**127, 2**128 - 1)],
}


@pytest.mark.parametrize(("name", "expected"), LOWEST_FIRST.items())
async def test_every_type_that_is_let_through_has_one_order(
    db_engine: AsyncEngine, name: str, expected: list[Any]
) -> None:
    """Real rows of each type, without a value as well, on either database and in memory."""
    column = VALUES.c[name]
    in_memory = ListSorting[Any](
        ("it.asc", "it.desc"),
        {"it": SortColumn(lambda row: getattr(row, name))},
        (),
        row_id=lambda row: row.id,
    )
    rows = [{"id": uuid.uuid4(), name: value} for value in _mixed([*expected, None])]
    async with db_engine.begin() as connection:
        await connection.run_sync(VALUES.metadata.drop_all)
        await connection.run_sync(VALUES.metadata.create_all)
        await connection.execute(VALUES.insert(), rows)
    try:
        for is_descending in (False, True):
            order = sql_order(SqlKey(column, is_descending), [], VALUES.c.id)
            written = [*(reversed(expected) if is_descending else expected), None]
            async with db_engine.connect() as connection:
                by_database = (await connection.scalars(select(column).order_by(*order))).all()
                read = (await connection.execute(select(VALUES))).all()
            assert by_database == written
            sorted_here = await in_memory.sort(read, "it.desc" if is_descending else "it.asc")
            assert [getattr(row, name) for row in sorted_here] == written
    finally:
        async with db_engine.begin() as connection:
            await connection.run_sync(VALUES.metadata.drop_all)
