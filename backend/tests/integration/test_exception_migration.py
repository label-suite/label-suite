"""The revision that adds the resolved exceptions, up and down (#1517).

Covers the spec ``database-migration`` requirement 「例外收尾的表可升可降」, with real rows on both
databases. PostgreSQL runs share one database, so every test starts with ``downgrade base`` and ends
at an empty head. What only happens to a SQLite file uses one of its own and runs in both rounds.
"""

import asyncio
import shutil
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import event, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import Base, create_engine
from app.modules.task.models.exceptions import AnnotationExceptionResolution
from tests.conftest import TEST_DATABASE_URL, alembic_config, run_alembic
from tests.integration.annotation_work_rows import history_row
from tests.integration.conftest import clear_accounts
from tests.integration.exception_rows import (
    CUSTOM,
    RESOLUTION,
    resolution_row,
    resolve,
    write_undecided,
)
from tests.integration.review_rows import store
from tests.integration.ruling_rows import review_again, rule, write_disputed
from tests.integration.test_arbitration_migration import parts, state
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

REVISION = "a3f6d08b27c1"
BEFORE = "c4a7e19d5b83"
INDEX = "ix_annotation_exception_resolution_run_vote"


def test_there_is_one_head_and_the_revision_sits_on_the_rulings() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty at the revision below, and leave it at an empty head."""
    await empty_history(db_engine)
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", BEFORE)
    try:
        yield db_engine
    finally:
        await run_alembic(db_engine, "upgrade", "head")
        await clear_accounts(db_engine)


def open_file(path: Path) -> AsyncEngine:
    return create_engine(DatabaseSettings(database_url=None, sqlite_path=path))


@pytest.fixture
async def lite(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file right below the revision with a unit that waits for the leader."""
    engine = open_file(tmp_path / "own.db")
    try:
        await run_alembic(engine, "upgrade", BEFORE)
        await write_undecided(engine, "lite")
        yield engine
    finally:
        await engine.dispose()


async def _count(engine: AsyncEngine) -> int:
    async with engine.connect() as conn:
        return len((await conn.execute(text(f"SELECT id FROM {RESOLUTION}"))).all())  # noqa: S608


# --- up, down and up again --------------------------------------------------------------


async def test_only_one_table_comes_and_goes(engine: AsyncEngine) -> None:
    """Scenario: 有收尾時拒絕降版 (2); nothing else changes."""
    await write_undecided(engine, "round-trip")
    before = await state(engine)

    await run_alembic(engine, "upgrade", REVISION)
    upgraded = await state(engine)
    await run_alembic(engine, "downgrade", BEFORE)
    downgraded = await state(engine)
    await run_alembic(engine, "upgrade", REVISION)

    assert downgraded == before
    assert await state(engine) == upgraded
    assert upgraded[1] == before[1] | {RESOLUTION: []}
    if engine.dialect.name == "sqlite":
        kept, new = _split(before[0], upgraded[0])
        assert kept and {name for _, name, _ in new} == {
            RESOLUTION,
            INDEX,
            *(f"{RESOLUTION}_reject_{each}" for each in ("replace", "update", "delete")),
        }
        return
    for old, now in zip(before[0], upgraded[0], strict=True):
        kept, new = _split(old, now)
        assert kept and new
        assert all(RESOLUTION in str(row) for row in new)


def _split(old: list[Any], new: list[Any]) -> tuple[bool, list[Any]]:
    """Return whether everything old is there as it was, and what is new."""
    return all(row in new for row in old), [row for row in new if row not in old]


# --- what the table refuses -------------------------------------------------------------


async def test_a_resolution_that_makes_no_sense_is_refused(engine: AsyncEngine) -> None:
    """Scenario: 升到最新後擋得住不合的收尾."""
    left = await write_undecided(engine, "refused")
    other = await write_undecided(engine, "elsewhere")
    await run_alembic(engine, "upgrade", REVISION)
    await store(engine, RESOLUTION, resolution_row(left))

    # SQLite answers before its own key does, because the insert would take the place of a row.
    twice = "append-only" if engine.dialect.name == "sqlite" else "unit_batch_vote"
    cases: tuple[tuple[dict[str, Any], str], ...] = (
        ({}, twice),
        ({"batch_no": 2, "action": "both"}, "action_allowed"),
        ({"batch_no": 2, "action": "exclude", "custom_answer": CUSTOM}, "custom_answer_only"),
        ({"batch_no": 0}, "batch_no_positive"),
        ({"batch_no": 2, "vote_id": left.leader}, r"(?i)foreign key"),
        ({"batch_no": 2, "assignment_id": left.leader}, r"(?i)foreign key"),
        # A member of another task.
        ({"batch_no": 2, "resolved_by_membership_id": other.leader}, r"(?i)foreign key"),
    )
    for wrong, match in cases:
        with pytest.raises(IntegrityError, match=match):
            await store(engine, RESOLUTION, resolution_row(left, **wrong))
    for sql in (f"UPDATE {RESOLUTION} SET reason = 'x'", f"DELETE FROM {RESOLUTION}"):  # noqa: S608
        with pytest.raises(IntegrityError, match=f"{RESOLUTION} is append-only"):
            async with engine.begin() as conn:
                await conn.execute(text(sql))
    assert await _count(engine) == 1


async def test_an_own_answer_takes_the_place_of_every_item(engine: AsyncEngine) -> None:
    """One confirmation, a row per item, the answer in the one that was opened."""
    left = await write_undecided(engine, "own-answer")
    await run_alembic(engine, "upgrade", REVISION)
    await store(engine, RESOLUTION, resolution_row(left))

    custom = {"batch_no": 2, "action": "custom", "request_digest": "1" * 64}
    await store(engine, RESOLUTION, resolution_row(left, **custom))
    await store(engine, RESOLUTION, resolution_row(left, 1, custom_answer=CUSTOM, **custom))

    model = AnnotationExceptionResolution
    async with engine.connect() as conn:
        rows = await conn.execute(
            select(model.vote_id, model.batch_no, model.custom_answer).order_by(model.batch_no)
        )
        found = {(row.vote_id, row.batch_no): row.custom_answer for row in rows}
    first, second = left.votes
    assert found == {(first, 1): None, (first, 2): None, (second, 2): CUSTOM}


# --- the way back -----------------------------------------------------------------------


async def test_a_resolution_stops_the_way_back(engine: AsyncEngine) -> None:
    """Scenario: 有收尾時拒絕降版 (1)."""
    left = await write_undecided(engine, "stop")
    await run_alembic(engine, "upgrade", REVISION)
    await store(engine, RESOLUTION, resolution_row(left))
    before = await state(engine)

    with pytest.raises(RuntimeError, match=r"^1 resolved exception\(s\) are stored"):
        await run_alembic(engine, "downgrade", BEFORE)

    assert await state(engine) == before


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_the_way_back_sees_a_resolution_that_is_being_written(engine: AsyncEngine) -> None:
    """It waits for whoever writes one, so none is lost between the look and the drop."""
    left = await write_undecided(engine, "racing")
    await run_alembic(engine, "upgrade", REVISION)

    async with engine.connect() as writer:
        await writer.execute(
            AnnotationExceptionResolution.__table__.insert(), [resolution_row(left)]
        )
        going = asyncio.create_task(run_alembic(engine, "downgrade", BEFORE))
        try:
            await until_somebody_waits(engine)
            assert not going.done()
        finally:
            await writer.commit()
    with pytest.raises(RuntimeError, match=r"^1 resolved exception"):
        await going

    assert await _count(engine) == 1


async def until_somebody_waits(engine: AsyncEngine) -> None:
    waits = text(
        "SELECT count(*) FROM pg_stat_activity"
        " WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    async with asyncio.timeout(10), engine.connect() as conn:
        while not await conn.scalar(waits):
            await conn.rollback()
            await asyncio.sleep(0.02)


# --- the version of before --------------------------------------------------------------


async def test_the_program_of_before_goes_on_beside_resolutions(engine: AsyncEngine) -> None:
    """What it writes still goes in, and what it must not touch is still refused."""
    settled = await write_undecided(engine, "settled")
    waiting = await write_undecided(engine, "waiting")
    fresh = await write_disputed(engine, "fresh")
    await run_alembic(engine, "upgrade", REVISION)
    async with engine.begin() as conn:
        await resolve(conn, settled)
    await store(engine, RESOLUTION, resolution_row(waiting))

    async with engine.begin() as conn:
        await rule(conn, fresh, settle=True)
    for number, unit in enumerate((settled.unit, waiting.unit), start=2):
        chain = unit.chain
        await store(
            engine,
            "annotation_history_event",
            history_row(chain.scope, chain.run_id, chain.assignment_id, event_no=number),
        )
        with pytest.raises(IntegrityError, match="annotation_review_unit was ruled on"):
            async with engine.begin() as conn:
                await review_again(conn, unit)


# --- a SQLite file ----------------------------------------------------------------------


async def test_the_stored_definitions_are_those_of_the_models(
    lite: AsyncEngine, tmp_path: Path
) -> None:
    """Word for word what the models would create; SQLAlchemy fixes no order of constraints."""
    await run_alembic(lite, "upgrade", REVISION)
    made = open_file(tmp_path / "models.db")
    try:
        async with made.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        stored, fresh = await definitions(lite), await definitions(made)
    finally:
        await made.dispose()

    for name in (RESOLUTION, INDEX):
        old, new = parts(stored[name]), parts(fresh[name])
        assert sorted(old) == sorted(new), name
        columns = [[p for p in each if not p.startswith("CONSTRAINT")] for each in (old, new)]
        assert columns[0] == columns[1], name


async def definitions(engine: AsyncEngine) -> dict[str, str]:
    async with engine.connect() as conn:
        rows = await conn.execute(text("SELECT name, sql FROM sqlite_master WHERE sql NOT NULL"))
        return {name: sql for name, sql in rows}


@contextmanager
def at_statement(engine: AsyncEngine, start: str, action: Any) -> Iterator[None]:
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


STEPS = [
    ("upgrade", "CREATE INDEX"),
    ("upgrade", f"CREATE TRIGGER {RESOLUTION}_reject_delete"),
    ("upgrade", "UPDATE alembic_version"),
    ("downgrade", "UPDATE alembic_version"),
]


@pytest.mark.parametrize(("direction", "point"), STEPS)
async def test_a_killed_process_leaves_the_old_schema_whole(
    lite: AsyncEngine, tmp_path: Path, direction: str, point: str
) -> None:
    """The files as they are on the disk at that moment, opened as after a crash, and run again."""
    target = REVISION if direction == "upgrade" else BEFORE
    if direction == "downgrade":
        await run_alembic(lite, "upgrade", REVISION)
    before = await state(lite)
    dead = tmp_path / "dead"
    dead.mkdir()

    def copy() -> None:
        for file in tmp_path.glob("own.db*"):
            if not file.name.endswith("-shm"):
                shutil.copy(file, dead / file.name)

    with at_statement(lite, point, copy):
        await run_alembic(lite, direction, target)
    finished = await state(lite)

    again = open_file(dead / "own.db")
    try:
        assert await state(again) == before
        await run_alembic(again, direction, target)
        assert await state(again) == finished
    finally:
        await again.dispose()


@pytest.mark.parametrize(("direction", "point"), STEPS)
async def test_a_failure_takes_everything_back(
    engine: AsyncEngine, direction: str, point: str
) -> None:
    """On either database, and the step can then be done again."""
    if engine.dialect.name == "postgresql":
        point = point.replace("_reject_delete", "_reject_truncate")
    await write_undecided(engine, "failing")
    target = REVISION if direction == "upgrade" else BEFORE
    if direction == "downgrade":
        await run_alembic(engine, "upgrade", REVISION)
    before = await state(engine)

    def fail() -> None:
        raise OSError("made up")

    with at_statement(engine, point, fail), pytest.raises(OSError, match="made up"):
        await run_alembic(engine, direction, target)

    assert await state(engine) == before
    await run_alembic(engine, direction, target)
    assert (await state(engine))[2] == target
