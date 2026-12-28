"""Read everything a test database holds, to compare two databases or two moments."""

from collections.abc import Callable
from typing import Any

from sqlalchemy import Connection, inspect, literal_column, select, table, text
from sqlalchemy.ext.asyncio import AsyncEngine

__all__ = ["database_state", "definitions"]


def _constraints_in_order(sql: str | None) -> list[str]:
    """Return the lines of a SQLite definition with the constraints sorted behind the rest.

    A batch migration rebuilds the table from a set of constraints, so two runs of the same
    migrations already write them in different orders.
    """
    lines = [line.strip().removesuffix(",") for line in (sql or "").splitlines()]
    constraints = sorted(line for line in lines if line.startswith("CONSTRAINT"))
    return [line for line in lines if not line.startswith("CONSTRAINT")] + constraints


def definitions(connection: Connection) -> Any:
    """Return the text of everything the database holds: tables, keys, triggers, comments.

    On PostgreSQL also the last number each sequence gave, which no row shows.
    """
    if connection.dialect.name == "sqlite":
        query = "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name"
        rows = connection.execute(text(query))
        return [(*row[:3], _constraints_in_order(row[3])) for row in rows]
    queries = (
        "SELECT table_name, column_name, data_type, is_nullable, column_default,"
        " col_description(format('%I', table_name)::regclass, ordinal_position)"
        " FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2",
        "SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint"
        " WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2",
        "SELECT proname, pg_get_functiondef(oid) FROM pg_proc"
        " WHERE pronamespace = 'public'::regnamespace ORDER BY 1",
        "SELECT tgname, tgenabled, pg_get_triggerdef(oid) FROM pg_trigger"
        " WHERE NOT tgisinternal ORDER BY 1",
        "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
        "SELECT relname, obj_description(oid) FROM pg_class WHERE relkind = 'r'"
        " AND relnamespace = 'public'::regnamespace ORDER BY 1",
        "SELECT sequencename, last_value FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1",
    )
    return [[tuple(row) for row in connection.execute(text(query))] for query in queries]


async def database_state(
    engine: AsyncEngine, *, without: Callable[[str], bool] = lambda column: False
) -> tuple[Any, dict[str, list[str]]]:
    """Return every definition and every row of every table, ``alembic_version`` included.

    Args:
        engine: The database to read.
        without: Says which columns, by name, to leave out of the rows.
    """
    async with engine.connect() as conn:
        found = await conn.run_sync(definitions)
        columns = await conn.run_sync(
            lambda sync: {
                name: [column["name"] for column in inspect(sync).get_columns(name)]
                for name in inspect(sync).get_table_names()
            }
        )
        rows = {}
        for name, names in columns.items():
            kept: list[Any] = [literal_column(f'"{column}"') for column in names]
            kept = [part for part, column in zip(kept, names, strict=True) if not without(column)]
            whole: Any = select(*kept).select_from(table(name))
            rows[name] = sorted(str(tuple(row)) for row in await conn.execute(whole))
        return found, rows
