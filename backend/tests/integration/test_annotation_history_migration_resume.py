"""Interrupted runs of the annotation history revision on SQLite (annotation-history §降版).

Covers the spec ``database-migration`` requirement "SQLite 的升版與降版中斷後可以重跑". SQLite
rebuilds the table through a second one, so a killed process can leave either or both of
them. Each state is made by hand from the two finished schemas, the run is repeated, and the
result must equal a run that was never interrupted. The tests use a SQLite file of their own
and so run the same in the PostgreSQL round.
"""

import re
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from app.modules.task.models import AnnotationHistoryEvent
from tests.conftest import run_alembic
from tests.integration.annotation_work_rows import WHEN, history_row, write_chain
from tests.support.protected_tables import delete_rows

pytestmark = pytest.mark.integration

EXCLUSION_REVISION = "a7d3e5f1b208"
HISTORY_REVISION = "b4e8d1c60a27"
TABLE = AnnotationHistoryEvent.__tablename__
LEFTOVER = f"_alembic_tmp_{TABLE}"


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file at the history revision that holds two paired events."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await run_alembic(engine, "upgrade", HISTORY_REVISION)
        chain = await write_chain(engine, "history-resume@example.test", dataset=True)
        second = history_row(
            chain.scope,
            chain.run_id,
            chain.assignment_id,
            event_no=2,
            started_at=WHEN,
            lead_time_ms=60_000,
        )
        async with engine.begin() as conn:
            await conn.execute(AnnotationHistoryEvent.__table__.insert(), [second])
        yield engine
    finally:
        await engine.dispose()


async def _schema(conn: AsyncConnection) -> dict[str, str]:
    """Return the DDL of the table, its indexes and its triggers, by name."""
    rows = await conn.execute(
        text("SELECT name, sql FROM sqlite_master WHERE tbl_name IN (:t, :l) AND sql IS NOT NULL"),
        {"t": TABLE, "l": LEFTOVER},
    )
    return {name: ddl for name, ddl in rows.all()}


def _sorted_parts(schema: dict[str, str]) -> dict[str, list[str]]:
    """Return each DDL as its sorted lines: Alembic writes the constraints in no fixed order."""
    return {name: sorted(re.split(r",?\s*\n\s*", ddl)) for name, ddl in schema.items()}


async def _state(engine: AsyncEngine) -> tuple[dict[str, str], list[Any], str]:
    async with engine.connect() as conn:
        history = AnnotationHistoryEvent.__table__
        rows = (await conn.execute(select(history).order_by(history.c.event_no))).all()
        version = (await conn.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()
        return await _schema(conn), [tuple(row) for row in rows], version


async def _bare(conn: AsyncConnection, kind: str) -> None:
    """Drop every trigger or every index of the table, as a rebuild leaves it."""
    rows = await conn.execute(
        text("SELECT name FROM sqlite_master WHERE type = :k AND tbl_name = :t AND sql NOT NULL"),
        {"k": kind, "t": TABLE},
    )
    for name in rows.scalars().all():
        await conn.execute(text(f'DROP {kind.upper()} "{name}"'))


async def _name_revision(conn: AsyncConnection, revision: str) -> None:
    await conn.execute(text("UPDATE alembic_version SET version_num = :r"), {"r": revision})


async def _add_leftover(conn: AsyncConnection, ddl: str) -> None:
    """Create the half-filled second table next to the real one."""
    await conn.exec_driver_sql(ddl.replace(TABLE, LEFTOVER, 1))
    await conn.execute(text(f"INSERT INTO {LEFTOVER} SELECT * FROM {TABLE} LIMIT 1"))  # noqa: S608


async def _only_leftover(conn: AsyncConnection) -> None:
    """Leave the finished second table under its temporary name, without any index."""
    await _bare(conn, "trigger")
    await _bare(conn, "index")
    await conn.execute(text(f"ALTER TABLE {TABLE} RENAME TO {LEFTOVER}"))


Interrupt = Callable[[AsyncEngine, dict[str, str]], Awaitable[None]]


async def _up_with_both_tables(engine: AsyncEngine, finished: dict[str, str]) -> None:
    await run_alembic(engine, "downgrade", EXCLUSION_REVISION)
    async with engine.begin() as conn:
        await _add_leftover(conn, finished[TABLE])


async def _up_with_only_the_new_table(engine: AsyncEngine, finished: dict[str, str]) -> None:
    async with engine.begin() as conn:
        await _only_leftover(conn)
        await _name_revision(conn, EXCLUSION_REVISION)


async def _up_before_the_protection(engine: AsyncEngine, finished: dict[str, str]) -> None:
    async with engine.begin() as conn:
        await _bare(conn, "trigger")
        await _bare(conn, "index")
        await _name_revision(conn, EXCLUSION_REVISION)


@pytest.mark.parametrize(
    "interrupt",
    [_up_with_both_tables, _up_with_only_the_new_table, _up_before_the_protection],
)
async def test_an_interrupted_upgrade_can_be_run_again(
    lite_engine: AsyncEngine, interrupt: Interrupt
) -> None:
    """升版中斷後重跑."""
    finished = await _state(lite_engine)
    await interrupt(lite_engine, finished[0])

    await run_alembic(lite_engine, "upgrade", HISTORY_REVISION)

    assert len(finished[1]) == 2
    schema, *rest = await _state(lite_engine)
    assert rest == [*finished[1:]]
    assert _sorted_parts(schema) == _sorted_parts(finished[0])


async def _down_without_the_protection(engine: AsyncEngine, below: dict[str, str]) -> None:
    async with engine.begin() as conn:
        await _bare(conn, "trigger")


async def _down_with_both_tables(engine: AsyncEngine, below: dict[str, str]) -> None:
    async with engine.begin() as conn:
        await _bare(conn, "trigger")
        await _add_leftover(conn, below[TABLE])


async def _down_with_only_the_old_table(engine: AsyncEngine, below: dict[str, str]) -> None:
    await run_alembic(engine, "downgrade", EXCLUSION_REVISION)
    async with engine.begin() as conn:
        await _only_leftover(conn)
        await _name_revision(conn, HISTORY_REVISION)


@pytest.mark.parametrize(
    "interrupt",
    [_down_without_the_protection, _down_with_both_tables, _down_with_only_the_old_table],
)
async def test_an_interrupted_downgrade_can_be_run_again(
    lite_engine: AsyncEngine, interrupt: Interrupt
) -> None:
    """降版中斷後重跑."""
    await run_alembic(lite_engine, "downgrade", EXCLUSION_REVISION)
    below = await _state(lite_engine)
    await run_alembic(lite_engine, "upgrade", HISTORY_REVISION)
    await interrupt(lite_engine, below[0])

    await run_alembic(lite_engine, "downgrade", EXCLUSION_REVISION)

    assert len(below[1]) == 2
    schema, *rest = await _state(lite_engine)
    assert rest == [*below[1:]]
    assert _sorted_parts(schema) == _sorted_parts(below[0])
    assert LEFTOVER not in below[0]


async def test_the_table_of_an_older_revision_can_be_emptied_by_the_tests(
    lite_engine: AsyncEngine,
) -> None:
    """The cleanup finds no trigger one revision below and must not need one."""
    await run_alembic(lite_engine, "downgrade", EXCLUSION_REVISION)
    async with lite_engine.begin() as conn:
        await delete_rows(conn, (AnnotationHistoryEvent,))

    assert (await _state(lite_engine))[1] == []
