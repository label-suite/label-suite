"""How the database would answer a statement of the application (annotation-review-unit D9)."""

import json
import re
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from sqlalchemy import Connection, Engine, event, text
from sqlalchemy.ext.asyncio import AsyncEngine

__all__ = [
    "LARGE",
    "Asked",
    "asked_of",
    "read_whole",
    "rows_visited",
    "run_walked_per_row",
    "text_sent",
    "visits_of",
    "whole_tables",
]

LARGE = frozenset(
    {
        "annotation_record",
        "annotation_review_draft",
        "annotation_review_unit",
        "dataset_item",
        "task_annotation_assignment",
        "task_annotation_exclusion",
        "task_item_search_text",
        "task_run_item",
    }
)
"""The tables that grow with the items and the annotations."""

type Asked = tuple[str, Any]
"""A statement and its values."""


_LOOKS_FOR_ROWS = frozenset({"SELECT", "WITH", "UPDATE", "DELETE"})
_LOOKS_FOR_NONE = frozenset(
    {"BEGIN", "COMMIT", "PRAGMA", "RELEASE", "ROLLBACK", "SAVEPOINT", "SET", "SHOW"}
)


def _is_looking_for_rows(statement: str) -> bool:
    """Whether a statement has a plan to look at; adding the rows it spells out has none.

    Raises:
        AssertionError: It is of a kind nobody has thought of here. It must not vanish: a test
            would pass on the others.
    """
    words = statement.split()
    if words[0] in _LOOKS_FOR_ROWS:
        return True
    adds_rows = words[0] == "INSERT" and "SELECT" not in words
    if adds_rows or words[0] in _LOOKS_FOR_NONE:
        return False
    raise AssertionError(f"a kind of statement whose plan nobody looks at: {statement[:80]}")


@contextmanager
def asked_of(engine: Engine) -> Iterator[list[Asked]]:
    """Collect every statement that looks for rows, to read or to change them, with its values.

    Raises:
        AssertionError: At the end, when one was of an unknown kind.
    """
    sent: list[Asked] = []
    seen: list[Asked] = []

    def record(_conn: Any, _cursor: Any, statement: str, values: Any, *_: Any) -> None:
        sent.append((statement, values))
        if statement.split()[0] in _LOOKS_FOR_ROWS:
            seen.append((statement, values))

    event.listen(engine, "before_cursor_execute", record)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", record)
    assert seen == [each for each in sent if _is_looking_for_rows(each[0])]


_NAMED = re.compile(rf"\b({'|'.join(sorted(LARGE))}) AS \"?(\w+)")

_NEVER_COUNTED = text(
    "UPDATE pg_class SET relpages = 0, reltuples = -1 "
    "WHERE relname = ANY(:names) AND relnamespace = 'public'::regnamespace"
)


def whole_tables(conn: Connection, asked: Asked, *, choosing_freely: bool = False) -> set[str]:
    """Return the large tables the database would read from end to end for a statement.

    Going through a whole index counts as well. SQLite calls a table by the name the statement
    gives it, so that is looked up; it says only ``SCAN`` when nothing narrows what it reads.

    Args:
        conn: A connection like the one that sent it; rolled back.
        asked: The statement.
        choosing_freely: PostgreSQL only: whether it plans as it does in production. Otherwise it
            avoids reading a whole table, which it prefers for every small one, and does not know
            that these are small, which depends on whether something has counted them.
    """
    statement, values = asked
    named = {alias: table for table, alias in _NAMED.findall(statement)}
    try:
        if conn.dialect.name == "sqlite":
            rows = conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", values)
            steps = [str(row[-1]).split() for row in rows]
            return {named.get(step[1], step[1]) for step in steps if step[0] == "SCAN"} & LARGE
        if not choosing_freely:
            conn.execute(text("SET LOCAL enable_seqscan = off"))
            conn.execute(_NEVER_COUNTED, {"names": list(LARGE)})
        found = conn.exec_driver_sql(f"EXPLAIN (FORMAT JSON) {statement}", values).scalar_one()
    finally:
        conn.rollback()
    plan = json.loads(found) if isinstance(found, str) else found
    return set(_scanned(plan[0]["Plan"])) & LARGE


def _is_bitmap_narrowed(step: dict[str, Any]) -> bool:
    """Whether every index a bitmap is made of is asked for something."""
    return "Index Cond" in step or (
        bool(step.get("Plans")) and all(map(_is_bitmap_narrowed, step["Plans"]))
    )


def _scanned(plan: dict[str, Any]) -> Iterator[str]:
    # A bitmap of an index is made by the steps below the one that names the table.
    below = plan.get("Plans", ()) if plan["Node Type"] == "Bitmap Heap Scan" else ()
    is_narrowed = "Index Cond" in plan or (bool(below) and all(map(_is_bitmap_narrowed, below)))
    if "Relation Name" in plan and "Scan" in plan["Node Type"] and not is_narrowed:
        yield plan["Relation Name"]
    for each in plan.get("Plans", ()):
        yield from _scanned(each)


def _written(value: Any) -> str:
    """Return a value of a statement the way ``EXECUTE`` takes it."""
    if value is None or isinstance(value, bool | int | float):
        return "NULL" if value is None else str(value)
    return "'" + str(value).replace("'", "''") + "'"


def rows_visited(conn: Connection, asked: Asked, *, generic: bool = False) -> float:
    """Return how many rows of ``LARGE`` PostgreSQL looks at for a statement, by running it.

    Args:
        conn: A connection like the one that sent it; rolled back.
        asked: The statement.
        generic: Whether to run it by the plan PostgreSQL may keep for a prepared statement, which
            is made without the values. The driver prepares every statement, so either can happen.
    """
    statement, values = asked
    explain = "EXPLAIN (ANALYZE, FORMAT JSON)"
    try:
        if generic:
            conn.exec_driver_sql("SET LOCAL plan_cache_mode = force_generic_plan")
            conn.exec_driver_sql(f"PREPARE measured AS {statement}")
            given = f"({', '.join(map(_written, values))})" if values else ""
            try:
                asked_for = f"{explain} EXECUTE measured{given}"
                found = conn.exec_driver_sql(asked_for).scalar_one()
            finally:
                conn.exec_driver_sql("DEALLOCATE measured")
        else:
            found = conn.exec_driver_sql(f"{explain} {statement}", values).scalar_one()
    finally:
        conn.rollback()
    plan = json.loads(found) if isinstance(found, str) else found
    return _visited(plan[0]["Plan"])


def _visited(plan: dict[str, Any]) -> float:
    here = 0.0
    if plan.get("Relation Name") in LARGE:
        looked = plan["Actual Rows"] + plan.get("Rows Removed by Filter", 0)
        here = (looked + plan.get("Rows Removed by Index Recheck", 0)) * plan["Actual Loops"]
    return here + sum(_visited(each) for each in plan.get("Plans", ()))


async def visits_of(
    engine: AsyncEngine, asked: list[Asked], *, generic: bool = False
) -> list[float]:
    """Return how many rows each statement looks at, in their order; SQLite does not count them.

    ``generic`` is that of ``rows_visited``.
    """
    if engine.dialect.name == "sqlite":
        return []

    def count(conn: Connection, each: Asked) -> float:
        return rows_visited(conn, each, generic=generic)

    async with engine.connect() as conn:
        return [await conn.run_sync(count, each) for each in asked]


async def read_whole(engine: AsyncEngine, asked: list[Asked]) -> set[str]:
    """Return the tables a statement reads from end to end, as the database plans by itself."""

    def whole(conn: Any, each: Asked) -> set[str]:
        return whole_tables(conn, each, choosing_freely=True)

    found: set[str] = set()
    async with engine.connect() as conn:
        for each in asked:
            found |= await conn.run_sync(whole, each)
    return found


_BY_THE_RUN = re.compile(r"\((?:task_)?run_id=\?\)$")


def run_walked_per_row(conn: Connection, asked: Asked) -> set[str]:
    """Return the large tables of which SQLite would go through a whole run for each row.

    It is a search by the run alone that is done again and again: in a correlated subquery, or in
    a join behind another table. The plan calls that a ``SEARCH``, so ``whole_tables`` does not see
    it, and SQLite does not count the rows.
    """
    statement, values = asked
    named = {alias: table for table, alias in _NAMED.findall(statement)}
    try:
        rows = conn.exec_driver_sql(f"EXPLAIN QUERY PLAN {statement}", values).all()
    finally:
        conn.rollback()
    parents = {row[0]: (row[1], str(row[-1])) for row in rows}

    def is_repeated(step: int) -> bool:
        while step in parents:
            step, detail = parents[step]
            if detail.startswith("CORRELATED"):
                return True
        return False

    found, begun = set[str](), set[int]()
    for step, parent, _, detail in rows:
        words = str(detail).split()
        if words[0] not in ("SCAN", "SEARCH"):
            continue
        is_inner = parent in begun
        begun.add(parent)
        by_the_run = _BY_THE_RUN.search(str(detail)) is not None
        if by_the_run and (is_inner or is_repeated(step)):
            found.add(named.get(words[1], words[1]))
    return found & LARGE


async def text_sent(engine: AsyncEngine, asked: list[Asked]) -> int:
    """Return how many bytes of text the database sends for these statements, by asking again."""
    async with engine.connect() as conn:
        rows = [(await conn.exec_driver_sql(*each)).all() for each in asked]
    texts = (value for some in rows for row in some for value in row if isinstance(value, str))
    return sum(len(value.encode()) for value in texts)
