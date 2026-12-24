"""Writing rows into a database that is not at the newest revision.

A migration test fills the tables of the revision it starts from. The models describe the newest
one, so an insert through them names columns that are not there yet, and every new column would
break the tests of the older revisions. Here a row is spelled out, its values say their types, and
the database says which columns it has. No model decides what is written.
"""

import uuid
from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, DateTime, Uuid, column, insert, inspect, table
from sqlalchemy.ext.asyncio import AsyncConnection
from sqlalchemy.types import NullType, TypeEngine

from app.core.db import Base

__all__ = ["write_rows"]


def _type_of(value: object) -> TypeEngine[Any]:
    if isinstance(value, uuid.UUID):
        return Uuid()
    if isinstance(value, datetime):
        # SQLite keeps no time zone, so another one would be stored as a wrong time.
        assert value.tzinfo is UTC
        return DateTime(timezone=True)
    return JSON() if isinstance(value, dict | list) else NullType()


async def write_rows(
    conn: AsyncConnection, name: str, rows: Sequence[Mapping[str, object]]
) -> None:
    """Insert rows into the table ``name`` as it is in this database, whatever its revision.

    Args:
        conn: The connection; not committed.
        name: The table.
        rows: Whole rows: no default of a model is added. A column that only a later revision
            has is left out, so the same row serves every revision.

    Raises:
        KeyError: A column is in no revision up to the newest: a misspelt one.
    """
    known = Base.metadata.tables[name].columns
    there = await conn.run_sync(lambda sync: {c["name"] for c in inspect(sync).get_columns(name)})
    for row in rows:
        for key in row:
            if key not in there and key not in known:
                raise KeyError(f"{name} has no column {key}")
        kept = {key: value for key, value in row.items() if key in there}
        columns = [column(key, _type_of(value)) for key, value in kept.items()]
        await conn.execute(insert(table(name, *columns)).values(kept))
