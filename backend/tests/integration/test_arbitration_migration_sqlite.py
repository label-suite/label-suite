"""What the revision of the rulings does to a SQLite file: edited, rebuilt, looked at (#1350).

SQLite cannot rebuild the table of the units, because drafts and reviews point at it, so its stored
definition is edited (clarification Q3). Every test here has a file of its own with a reviewed, a
drafted and a pending unit: an empty one would hide the difference. The tests run the same in the
PostgreSQL round.
"""

import shutil
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import Base, create_engine
from tests.conftest import run_alembic
from tests.integration.ruling_rows import UNIT
from tests.integration.test_arbitration_migration import (
    BEFORE,
    HISTORY,
    REVISION,
    parts,
    write_three_units,
)

pytestmark = pytest.mark.integration

TOUCHED = (
    UNIT,
    HISTORY,
    "annotation_arbitration_vote",
    "annotation_final_answer",
    "ix_annotation_review_unit_run_ruled_by",
    "ix_annotation_arbitration_vote_run_choice",
)


def _open(path: Path) -> AsyncEngine:
    return create_engine(DatabaseSettings(database_url=None, sqlite_path=path))


@pytest.fixture
async def lite(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a file right below the revision with the three kinds of units."""
    engine = _open(tmp_path / "own.db")
    try:
        await run_alembic(engine, "upgrade", BEFORE)
        await write_three_units(engine)
        yield engine
    finally:
        await engine.dispose()


async def _state(engine: AsyncEngine) -> tuple[dict[str, str], dict[str, list[Any]]]:
    """Return every stored definition and every row, the revision included."""
    async with engine.connect() as conn:
        found = await conn.execute(text("SELECT name, type, sql FROM sqlite_master"))
        stored = {name: (kind, sql) for name, kind, sql in found if sql is not None}
        rows = {}
        for name, (kind, _) in stored.items():
            if kind == "table":
                rows[name] = [tuple(r) for r in await conn.execute(text(f"SELECT * FROM {name}"))]  # noqa: S608
    return {name: sql for name, (_, sql) in stored.items()}, rows


def _alike(state: tuple[dict[str, str], Any]) -> tuple[dict[str, list[str]], Any]:
    return {name: sorted(parts(sql)) for name, sql in state[0].items()}, state[1]


async def test_the_stored_definitions_are_those_of_the_models(
    lite: AsyncEngine, tmp_path: Path
) -> None:
    """Word for word what the models would create, the columns in their order as well.

    At the head, because the models are those of today: #1259 adds a column to the rulings.
    Three things differ and mean nothing: the order of the constraints, which SQLAlchemy does not
    fix; line breaks, because SQLite adds a column on the line of the one before it; and the quotes
    SQLite puts around the name of a table that was renamed, as a rebuilt one is.
    """
    await run_alembic(lite, "upgrade", "head")
    stored, _ = await _state(lite)
    made = _open(tmp_path / "models.db")
    try:
        async with made.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        fresh, _ = await _state(made)
    finally:
        await made.dispose()

    for name in TOUCHED:
        old, new = (parts(each[name].replace(f'"{name}"', name)) for each in (stored, fresh))
        assert sorted(old) == sorted(new), name
        columns = [[p for p in each if not p.startswith("CONSTRAINT")] for each in (old, new)]
        assert columns[0] == columns[1], name


async def test_the_way_back_leaves_the_definition_word_for_word(lite: AsyncEngine) -> None:
    before = await _state(lite)

    await run_alembic(lite, "upgrade", REVISION)
    await run_alembic(lite, "downgrade", BEFORE)

    after = await _state(lite)
    assert after[0][UNIT] == before[0][UNIT]
    assert _alike(after) == _alike(before)


# --- broken off -------------------------------------------------------------------------


@contextmanager
def _at(engine: AsyncEngine, start: str, action: Any) -> Iterator[None]:
    """Do ``action`` right before the first statement that starts with ``start`` is sent."""
    done = False

    def before(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        nonlocal done
        if not done and statement.lstrip().startswith(start):
            done = True
            action()

    event.listen(engine.sync_engine, "before_cursor_execute", before)
    try:
        yield
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", before)
    assert done, f"nothing starts with {start}"


POINTS = ["DROP TABLE annotation_history_event", "PRAGMA integrity_check", "UPDATE alembic_version"]
"""After the definition of the unit was written: before the history is swapped, before the whole
file is looked at, and at the very end."""


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
@pytest.mark.parametrize("point", POINTS)
async def test_a_failure_leaves_the_old_schema_whole(
    lite: AsyncEngine, direction: str, point: str
) -> None:
    target = REVISION if direction == "upgrade" else BEFORE
    if direction == "downgrade":
        await run_alembic(lite, "upgrade", REVISION)
    before = await _state(lite)

    def fail() -> None:
        raise OSError("made up")

    with _at(lite, point, fail), pytest.raises(OSError, match="made up"):
        await run_alembic(lite, direction, target)

    assert await _state(lite) == before
    await run_alembic(lite, direction, target)
    assert (await _state(lite))[1]["alembic_version"] == [(target,)]


@pytest.mark.parametrize("point", POINTS)
async def test_a_killed_process_leaves_the_old_schema_whole(
    lite: AsyncEngine, tmp_path: Path, point: str
) -> None:
    """The files as they are on the disk at that moment, opened as after a crash."""
    before = await _state(lite)
    dead = tmp_path / "dead"
    dead.mkdir()

    def copy() -> None:
        for file in tmp_path.glob("own.db*"):
            if not file.name.endswith("-shm"):
                shutil.copy(file, dead / file.name)

    with _at(lite, point, copy):
        await run_alembic(lite, "upgrade", REVISION)
    finished = _alike(await _state(lite))

    again = _open(dead / "own.db")
    try:
        assert await _state(again) == before
        await run_alembic(again, "upgrade", REVISION)
        assert _alike(await _state(again)) == finished
    finally:
        await again.dispose()


# --- the two checks are read ------------------------------------------------------------


BROKEN = {
    "the integrity check failed": (
        "ignore_check_constraints = ON",
        f"UPDATE {UNIT} SET review_version = -1 WHERE reviewed_at IS NULL",  # noqa: S608
        f"UPDATE {UNIT} SET review_version = 0 WHERE reviewed_at IS NULL",  # noqa: S608
        "ignore_check_constraints = OFF",
    ),
    "a foreign key points at no row": (
        "foreign_keys = OFF",
        f"UPDATE {UNIT} SET dataset_item_id = dataset_item_id, run_id = 'none'"  # noqa: S608
        " WHERE review_version = 1",
        f"UPDATE {UNIT} SET run_id = (SELECT task_run_id FROM task_annotation_assignment a"  # noqa: S608
        f" WHERE a.id = {UNIT}.assignment_id) WHERE review_version = 1",
        "foreign_keys = ON",
    ),
}
"""What the check says, how to let a wrong row in, the row, the right one, and back again."""


async def _break(engine: AsyncEngine, off: str, statement: str, on: str) -> None:
    async with engine.connect() as conn:
        await conn.exec_driver_sql(f"PRAGMA {off}")
        await conn.exec_driver_sql(statement)
        await conn.commit()
        await conn.exec_driver_sql(f"PRAGMA {on}")


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
@pytest.mark.parametrize("message", BROKEN)
async def test_what_the_checks_find_takes_everything_back(
    lite: AsyncEngine, direction: str, message: str
) -> None:
    """A row that is wrong already: the answer of the check is read, and nothing is kept."""
    off, wrong, right, on = BROKEN[message]
    target = REVISION if direction == "upgrade" else BEFORE
    if direction == "downgrade":
        await run_alembic(lite, "upgrade", REVISION)
    await _break(lite, off, wrong, on)
    before = await _state(lite)

    with pytest.raises(RuntimeError, match=message):
        await run_alembic(lite, direction, target)

    await lite.dispose()
    assert await _state(lite) == before
    await _break(lite, off, right, on)
    await run_alembic(lite, direction, target)
    assert (await _state(lite))[1]["alembic_version"] == [(target,)]


async def test_another_definition_is_left_alone(lite: AsyncEngine) -> None:
    """The constraints are there already, in whatever form: nothing is written twice."""
    async with lite.begin() as conn:
        await conn.exec_driver_sql("PRAGMA writable_schema = ON")
        await conn.exec_driver_sql(
            "UPDATE sqlite_master SET sql = replace(sql, 'settled_was_reviewed CHECK',"  # noqa: S608
            f" 'ruled_together CHECK') WHERE name = '{UNIT}'"  # noqa: S608
        )
        await conn.exec_driver_sql("PRAGMA writable_schema = OFF")
    await lite.dispose()
    before = await _state(lite)

    with pytest.raises(RuntimeError, match=f"the definition of {UNIT} is not"):
        await run_alembic(lite, "upgrade", REVISION)

    await lite.dispose()
    assert await _state(lite) == before
