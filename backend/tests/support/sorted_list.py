"""A list that exists only in tests, sorted the way every list of the product will be (#1370, D6).

Its table is in no migration and its route in no product. The route takes the four steps of
system-design §讀取的步驟: read what decides the order, sort, cut the page, read what is shown.
"""

import uuid
from collections.abc import AsyncIterator, Iterable, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Annotated, Any, Literal, get_args

import httpx
from fastapi import APIRouter, Depends, FastAPI, Query, Request
from sqlalchemy import Boolean, Column, Date, Integer, MetaData, Row, String, Table, Uuid, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.db import UtcDateTime, get_db, read_snapshot
from app.core.envelope import ok
from app.core.list_sorting import ListSorting, SortColumn, SortKey
from app.core.schemas import ApiResponse, PaginationParams, ResponseModel
from app.core.text_order import exact_key, text_key
from app.main import create_api_router

__all__ = ["ITEMS", "PAGE_QUERY", "PATH", "Item", "add_items", "read_page", "sorted_list"]

PATH = "/api/v1/probe-sorted-items"
PAGE_QUERY = "WHERE probe_sorted_items.id IN"
"""What only the statement of the last step holds."""
ITEMS = Table(
    "probe_sorted_items",
    MetaData(),
    Column("id", Uuid, primary_key=True),
    Column("name", String, nullable=False),
    Column("created_at", UtcDateTime),
    Column("amount", Integer),
    Column("due_on", Date),
    Column("is_test", Boolean, nullable=False),
)
"""``is_test`` is not shown, and nothing about the order may give it away."""

type Choice = Literal["name.asc", "name.desc", "created_at.asc", "created_at.desc"]
type Sorted = Row[Any, Any, Any, Any, Any]


@dataclass(frozen=True)
class Item:
    """One row to write."""

    name: str = "same"
    created_at: datetime | None = None
    amount: int | None = None
    due_on: date | None = None
    is_test: bool = False
    id: uuid.UUID = field(default_factory=uuid.uuid4)


SORTING = ListSorting[Sorted](
    get_args(Choice.__value__),
    {
        "name": SortColumn(lambda row: text_key(row.name)),
        "created_at": SortColumn(lambda row: row.created_at),
    },
    (
        SortKey(lambda row: row.created_at, descending=True),
        SortKey(lambda row: text_key(row.name)),
        SortKey(lambda row: row.amount),
        SortKey(lambda row: row.due_on, descending=True),
        SortKey(lambda row: exact_key(row.name)),
    ),
    row_id=lambda row: row.id,
)


class SortedItemData(ResponseModel):
    """One row as it is shown."""

    id: uuid.UUID
    name: str
    amount: int | None


class SortedPageData(ResponseModel):
    """One page and the count of all rows."""

    items: list[SortedItemData]
    total: int


class SortedListParams(PaginationParams):
    """The page and the order."""

    sort: Choice = "created_at.desc"


_router = APIRouter()


@_router.get("/probe-sorted-items")
async def list_sorted_items(
    request: Request,
    params: Annotated[SortedListParams, Query()],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ApiResponse[SortedPageData]:
    """Return one page in the chosen order."""
    c = ITEMS.c
    async with read_snapshot(db):
        rows = (await db.execute(select(c.id, c.name, c.created_at, c.amount, c.due_on))).all()
        ordered = await SORTING.sort(rows, params.sort)
        ids = [row.id for row in ordered[params.offset : params.offset + params.limit]]
        shown = await db.execute(select(c.id, c.name, c.amount).where(c.id.in_(ids)))
        by_id = {row.id: row for row in shown}
    page = [
        SortedItemData(id=each, name=by_id[each].name, amount=by_id[each].amount) for each in ids
    ]
    return ok(SortedPageData(items=page, total=len(rows)), request)


@asynccontextmanager
async def sorted_list(app: FastAPI, engine: AsyncEngine) -> AsyncIterator[None]:
    """Serve the list with an empty table, and take the table away afterwards."""
    async with engine.begin() as connection:
        await connection.run_sync(ITEMS.metadata.drop_all)
        await connection.run_sync(ITEMS.metadata.create_all)
    api = create_api_router()
    api.include_router(_router)
    app.include_router(api)
    try:
        yield
    finally:
        async with engine.begin() as connection:
            await connection.run_sync(ITEMS.metadata.drop_all)


async def add_items(engine: AsyncEngine, items: Iterable[Item]) -> None:
    """Replace the rows by these, written in this order, and commit."""
    rows = [vars(item) for item in items]
    async with engine.begin() as connection:
        await connection.execute(ITEMS.delete())
        await connection.execute(ITEMS.insert(), rows)


async def read_page(client: httpx.AsyncClient, **params: Any) -> tuple[Sequence[Any], int]:
    """Return the rows of one page and the total."""
    response = await client.get(PATH, params=params)
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    return data["items"], data["total"]
