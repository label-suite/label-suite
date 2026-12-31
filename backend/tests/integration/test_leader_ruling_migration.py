"""The revision that records as what somebody ruled, up and down (#1259).

Covers the spec ``database-migration`` requirement 「票記得是誰以什麼身分裁的」, with real rows on
both databases. PostgreSQL runs share one database, so every test starts with ``downgrade base`` and
ends at an empty head. What only happens to a SQLite file uses one of its own and runs in both
rounds.
"""

import asyncio
import shutil
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.db import Base
from tests.conftest import TEST_DATABASE_URL, alembic_config, run_alembic
from tests.integration.conftest import clear_accounts
from tests.integration.exception_rows import RESOLUTION, resolution_row, write_undecided
from tests.integration.review_rows import store
from tests.integration.revision_rows import write_rows
from tests.integration.ruling_rows import VOTE, rule, vote_row, write_disputed
from tests.integration.test_arbitration_migration import parts, state
from tests.integration.test_exception_migration import (
    at_statement,
    definitions,
    open_file,
    until_somebody_waits,
)
from tests.support.protected_tables import empty_history

pytestmark = pytest.mark.integration

REVISION = "e4c8b1f7a92d"
BEFORE = "b7d2c9e4f135"
LEADER = "leader_no_arbiter"


def test_there_is_one_head_and_the_revision_sits_on_the_counting() -> None:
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


@pytest.fixture
async def lite(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file right below the revision with a unit an arbiter ruled on."""
    engine = open_file(tmp_path / "own.db")
    try:
        await run_alembic(engine, "upgrade", BEFORE)
        await write_undecided(engine, "lite")
        yield engine
    finally:
        await engine.dispose()


async def _ruled_as(engine: AsyncEngine) -> list[str]:
    async with engine.connect() as conn:
        rows = await conn.execute(text(f"SELECT ruled_as FROM {VOTE} ORDER BY ruled_as"))  # noqa: S608
        return [ruled_as for (ruled_as,) in rows]


# --- up, down and up again --------------------------------------------------------------


async def test_every_ruling_of_before_is_an_arbiters(engine: AsyncEngine) -> None:
    """Scenario: 升版之後舊的票都是仲裁者裁的; the votes are still what the others refer to."""
    left = await write_undecided(engine, "before")
    await store(engine, RESOLUTION, resolution_row(left))
    before = await state(engine)

    await run_alembic(engine, "upgrade", REVISION)
    upgraded = await state(engine)

    assert await _ruled_as(engine) == ["arbiter", "arbiter"]
    assert {**upgraded[1], VOTE: []} == {**before[1], VOTE: []}
    await store(engine, RESOLUTION, resolution_row(left, 1, batch_no=2))

    if engine.dialect.name == "sqlite":
        # The table is added to and not built again: its triggers and all the rest are as before.
        assert [each for each in upgraded[0] if each[1] != VOTE] == [
            each for each in before[0] if each[1] != VOTE
        ]
        return
    for old, now in zip(before[0], upgraded[0], strict=True):
        new = [row for row in now if row not in old]
        assert all(row in now for row in old)
        assert all("ruled_as" in str(row) for row in new)


async def test_the_way_back_and_up_again_changes_nothing(engine: AsyncEngine) -> None:
    """Scenario: 有負責人裁定時拒絕降版 (2): only arbiters ruled."""
    await write_undecided(engine, "round-trip")
    before = await state(engine)

    await run_alembic(engine, "upgrade", REVISION)
    upgraded = await state(engine)
    await run_alembic(engine, "downgrade", BEFORE)
    downgraded = await state(engine)
    await run_alembic(engine, "upgrade", REVISION)

    assert downgraded == before
    assert await state(engine) == upgraded


# --- what the column refuses ------------------------------------------------------------


async def test_only_the_three_can_be_written_and_none_is_changed(engine: AsyncEngine) -> None:
    unit = await write_disputed(engine, "refused")
    await run_alembic(engine, "upgrade", REVISION)

    for number, ruled_as in enumerate(("arbiter", LEADER, "leader_arbiters_involved"), start=1):
        await store(engine, VOTE, vote_row(unit, number, ruled_as=ruled_as))
    for wrong, match in (
        ({"ruled_as": "project_leader"}, "ruled_as_allowed"),
        ({"ruled_as": None}, r"(?i)not.null"),
    ):
        with pytest.raises(IntegrityError, match=match):
            await store(engine, VOTE, vote_row(unit, 4, **wrong))
    for sql in (f"UPDATE {VOTE} SET ruled_as = 'arbiter'", f"DELETE FROM {VOTE}"):  # noqa: S608
        with pytest.raises(IntegrityError, match=f"{VOTE} is append-only"):
            async with engine.begin() as conn:
                await conn.execute(text(sql))

    assert await _ruled_as(engine) == ["arbiter", "leader_arbiters_involved", LEADER]


async def test_the_program_of_before_goes_on_ruling(engine: AsyncEngine) -> None:
    """It does not name the column, and whoever rules with it is an arbiter."""
    fresh = await write_disputed(engine, "fresh")
    await run_alembic(engine, "upgrade", REVISION)

    async with engine.begin() as conn:
        await rule(conn, fresh, settle=True)

    assert await _ruled_as(engine) == ["arbiter"]


# --- the way back -----------------------------------------------------------------------


async def test_a_leaders_ruling_stops_the_way_back(engine: AsyncEngine) -> None:
    """Scenario: 有負責人裁定時拒絕降版 (1)."""
    unit = await write_disputed(engine, "stop")
    await run_alembic(engine, "upgrade", REVISION)
    await store(engine, VOTE, vote_row(unit, 1))
    await store(engine, VOTE, vote_row(unit, 2, ruled_as=LEADER))
    before = await state(engine)

    with pytest.raises(RuntimeError, match=r"^1 item\(s\) a project leader ruled on are stored"):
        await run_alembic(engine, "downgrade", BEFORE)

    assert await state(engine) == before


@pytest.mark.postgres
@pytest.mark.skipif(TEST_DATABASE_URL is None, reason="needs TEST_DATABASE_URL (PostgreSQL)")
async def test_the_way_back_sees_a_ruling_that_is_being_written(engine: AsyncEngine) -> None:
    """It waits for whoever writes one, so none is lost between the look and the drop."""
    unit = await write_disputed(engine, "racing")
    await run_alembic(engine, "upgrade", REVISION)

    async with engine.connect() as writer:
        await write_rows(writer, VOTE, [vote_row(unit, ruled_as=LEADER)])
        going = asyncio.create_task(run_alembic(engine, "downgrade", BEFORE))
        try:
            await until_somebody_waits(engine)
            assert not going.done()
        finally:
            await writer.commit()
    with pytest.raises(RuntimeError, match=r"^1 item\(s\)"):
        await going

    assert await _ruled_as(engine) == [LEADER]


# --- a SQLite file ----------------------------------------------------------------------


async def test_the_stored_definition_is_that_of_the_model(
    lite: AsyncEngine, tmp_path: Path
) -> None:
    """What the model would create, word for word and in the same order of columns."""
    await run_alembic(lite, "upgrade", REVISION)
    made = open_file(tmp_path / "models.db")
    try:
        async with made.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        stored, fresh = await definitions(lite), await definitions(made)
    finally:
        await made.dispose()

    old, new = parts(stored[VOTE]), parts(fresh[VOTE])
    assert sorted(old) == sorted(new)
    columns = [[p for p in each if not p.startswith("CONSTRAINT")] for each in (old, new)]
    assert columns[0] == columns[1]


STEPS = [
    ("upgrade", "UPDATE alembic_version"),
    ("downgrade", f"ALTER TABLE {VOTE} DROP COLUMN"),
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
    await write_undecided(engine, "failing")
    target = REVISION if direction == "upgrade" else BEFORE
    if direction == "downgrade":
        await run_alembic(engine, "upgrade", REVISION)
    before: Any = await state(engine)

    def fail() -> None:
        raise OSError("made up")

    with at_statement(engine, point, fail), pytest.raises(OSError, match="made up"):
        await run_alembic(engine, direction, target)

    assert await state(engine) == before
    await run_alembic(engine, direction, target)
    assert (await state(engine))[2] == target
