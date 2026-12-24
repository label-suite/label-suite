"""One page of a sorted list is one moment (#1370, design D5; spec 處理期間資料被改動).

The change is committed on another connection after the page was cut and before it is read.
"""

import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Executable
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.support.pause import read_during
from tests.support.sorted_list import ITEMS, PAGE_QUERY, Item, add_items, read_page, sorted_list

pytestmark = pytest.mark.integration

FIRST, SECOND, THIRD, NEW = (uuid.UUID(int=number) for number in range(1, 5))
CHANGES: dict[str, tuple[Executable, list[str]]] = {
    "a row in front of all": (
        ITEMS.insert().values(id=NEW, name="1", is_test=False),
        ["1", "Amy"],
    ),
    "another name": (ITEMS.update().where(ITEMS.c.id == FIRST).values(name="陳"), ["bob", "王"]),
    "a row less": (ITEMS.delete().where(ITEMS.c.id == SECOND), ["Amy", "王"]),
}


@pytest.fixture
async def listed(app: FastAPI, db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Serve the list with three rows."""
    async with sorted_list(app, db_engine):
        rows = [Item("王", id=THIRD), Item("Amy", id=FIRST), Item("bob", id=SECOND)]
        await add_items(db_engine, rows)
        yield db_engine


@pytest.mark.parametrize(("change", "afterwards"), CHANGES.values(), ids=CHANGES.keys())
async def test_a_change_meanwhile_is_seen_by_the_next_request_only(
    client: httpx.AsyncClient,
    app: FastAPI,
    listed: AsyncEngine,
    change: Executable,
    afterwards: list[str],
) -> None:
    async def commit() -> None:
        async with listed.begin() as connection:
            await connection.execute(change)

    reading = read_page(client, sort="name.asc", limit=2)
    items, total = await read_during(app.state.engine.sync_engine, PAGE_QUERY, reading, commit)

    assert [(item["id"], item["name"]) for item in items] == [
        (str(FIRST), "Amy"),
        (str(SECOND), "bob"),
    ]
    assert total == 3
    items, total = await read_page(client, sort="name.asc", limit=2)
    assert [item["name"] for item in items] == afterwards
    assert total == {"1": 4, "bob": 3, "Amy": 2}[afterwards[0]]
