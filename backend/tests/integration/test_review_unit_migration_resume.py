"""Interrupted runs of the review revision on SQLite (annotation-review-assignment D9, R3).

Covers the spec ``database-migration`` requirement "SQLite 的這一次升版與降版中斷後可以重跑". A run
that fails is undone as a whole; one that was killed under an older driver may leave tables behind
while the database still names the revision below, and that state is made by hand. The tests use a
SQLite file of their own and so run the same in the PostgreSQL round.
"""

from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, event, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from tests.conftest import run_alembic
from tests.integration.annotation_work_rows import WHEN
from tests.integration.review_board import Board, write_board
from tests.integration.review_rows import REVIEW_TABLES
from tests.integration.test_review_unit_migration import REVIEW_REVISION, below

pytestmark = pytest.mark.integration

UNIT = "annotation_review_unit"


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file of its own right below the revision."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await run_alembic(engine, "upgrade", below())
        yield engine
    finally:
        await engine.dispose()


async def _board(engine: AsyncEngine) -> Board:
    """Write an official run with two reviewers, one of them not on the roster yet."""
    task = await write_board(engine, "resume", status="official_run_in_progress")
    await task.reviewer(order=0)
    await task.reviewer(order=None, joined=WHEN + timedelta(hours=1))
    run = await task.official()
    for position in range(6):
        await task.work(run, position, minute=position)
    return task


async def _state(engine: AsyncEngine, task: Board) -> tuple[Any, ...]:
    """Return the whole schema, whose every unit is, and the roster."""
    async with engine.connect() as conn:
        ddl = await conn.execute(
            text("SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name")
        )
        schema = [(name, sorted(sql.split("\n"))) for name, sql in ddl]
    return schema, await task.units(), await task.roster()


@contextmanager
def _killed_at(start: str, count: int = 1) -> Iterator[None]:
    """Fail the ``count``-th statement that starts with ``start``."""
    seen = 0

    def before(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        nonlocal seen
        if statement.lstrip().startswith(start):
            seen += 1
            if seen == count:
                raise RuntimeError("the process was killed")

    event.listen(Engine, "before_cursor_execute", before)
    try:
        yield
    finally:
        event.remove(Engine, "before_cursor_execute", before)


@pytest.mark.parametrize(
    "point",
    [(f"INSERT INTO {UNIT}", 1), (f"UPDATE {UNIT}", 2)],
    ids=["after the tables", "half handed out"],
)
async def test_an_interrupted_upgrade_ends_as_if_it_never_was(
    lite_engine: AsyncEngine, point: tuple[str, int]
) -> None:
    """Scenario: 升版中斷後重跑結果相同."""
    task = await _board(lite_engine)
    await run_alembic(lite_engine, "upgrade", REVIEW_REVISION)
    finished = await _state(lite_engine, task)
    await run_alembic(lite_engine, "downgrade", below())
    async with lite_engine.begin() as conn:
        joined = text("DELETE FROM task_reviewer_roster_member WHERE sort_order > 0")
        await conn.execute(joined)

    with _killed_at(*point), pytest.raises(RuntimeError, match="killed"):
        await run_alembic(lite_engine, "upgrade", REVIEW_REVISION)
    assert len(await task.roster()) == 1
    await run_alembic(lite_engine, "upgrade", REVIEW_REVISION)

    assert await _state(lite_engine, task) == finished
    assert len(finished[1]) == 6 and len(set(finished[1].values())) == 2


@pytest.mark.parametrize("reviewed", [False, True])
async def test_tables_left_behind_are_cleared_unless_a_review_is_in_them(
    lite_engine: AsyncEngine, reviewed: bool
) -> None:
    """The three tables are there with rows, and the version still names the revision below."""
    task = await _board(lite_engine)
    await run_alembic(lite_engine, "upgrade", REVIEW_REVISION)
    finished = await _state(lite_engine, task)
    async with lite_engine.begin() as conn:
        await conn.execute(text(f"UPDATE {UNIT} SET reviewer_membership_id = NULL"))  # noqa: S608
        if reviewed:
            someone = (await task.roster())[0][0]
            await conn.execute(
                text(
                    f"UPDATE {UNIT} SET review_version = 1, reviewed_at = :at,"  # noqa: S608
                    " reviewer_membership_id = :who WHERE rowid = 1"
                ),
                {"at": "2026-12-20 08:00:00.000000", "who": someone.hex},
            )
        await conn.execute(text("UPDATE alembic_version SET version_num = :r"), {"r": below()})

    if reviewed:
        with pytest.raises(RuntimeError, match="reviewed already"):
            await run_alembic(lite_engine, "upgrade", REVIEW_REVISION)
        assert len(await task.units()) == 6
        return
    await run_alembic(lite_engine, "upgrade", REVIEW_REVISION)

    assert await _state(lite_engine, task) == finished


async def test_an_interrupted_step_down_can_be_run_again(lite_engine: AsyncEngine) -> None:
    """Scenario: 降版中斷後重跑, stopped after one table was gone."""
    task = await _board(lite_engine)
    await run_alembic(lite_engine, "upgrade", REVIEW_REVISION)
    roster = await task.roster()

    with _killed_at("DROP TABLE", 2), pytest.raises(RuntimeError, match="killed"):
        await run_alembic(lite_engine, "downgrade", below())
    async with lite_engine.begin() as conn:
        await conn.execute(text("DROP TABLE IF EXISTS annotation_review_submission_revision"))
    await run_alembic(lite_engine, "downgrade", below())

    async with lite_engine.connect() as conn:
        tables = set((await conn.execute(text("SELECT name FROM sqlite_master"))).scalars())
        records = (await conn.execute(text("SELECT count(*) FROM annotation_record"))).scalar_one()
    assert REVIEW_TABLES.isdisjoint(tables)
    assert (records, await task.roster()) == (6, roster)
