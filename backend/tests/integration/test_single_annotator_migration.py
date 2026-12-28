"""The revision that lets an item go to one annotator, up and down (#1406).

Spec ``database-migration`` 「最少標記者數的下限在兩種資料庫上可升可降」, with real rows on both
databases. PostgreSQL runs share one database, so every test starts with ``downgrade base`` and
ends at an empty head. What only happens to SQLite, whose stored definition is edited, uses a
file of its own and so runs the same in both rounds.
"""

import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, event, inspect, literal_column, select, table, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from app.core.config import DatabaseSettings
from app.core.db import create_engine
from tests.conftest import TEST_DATABASE_URL, alembic_config, run_alembic
from tests.factories.tasks import EMPTY_GUIDELINE
from tests.integration.annotation_work_rows import (
    WHEN,
    WorkChain,
    snapshot_row,
    write_chain,
)
from tests.integration.conftest import clear_accounts
from tests.integration.revision_rows import write_rows

pytestmark = pytest.mark.integration

REVISION = "b7e2c94d1a60"
BEFORE = "f4b7d2c81e63"
CHECKS = {
    "task": "ck_task_min_annotators_minimum",
    "task_sample_snapshot": "ck_task_sample_snapshot_min_annotators_minimum",
}
ON_SQLITE = TEST_DATABASE_URL is None


def test_the_revision_sits_on_the_deletion_of_versions() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(REVISION)

    assert script.get_heads() == [REVISION]
    assert revision is not None
    assert revision.down_revision == BEFORE


@pytest.fixture
async def engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database empty at the revision below, and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", BEFORE)
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "upgrade", "head")


@pytest.fixture
async def lite_engine(tmp_path: Path) -> AsyncIterator[AsyncEngine]:
    """Yield a SQLite file at the revision below, whichever database the round has."""
    engine = create_engine(DatabaseSettings(database_url=None, sqlite_path=tmp_path / "own.db"))
    try:
        await run_alembic(engine, "upgrade", BEFORE)
        yield engine
    finally:
        await engine.dispose()


# --- what the tests look at -------------------------------------------------------------


def _definitions(connection: Connection) -> Any:
    """Return the text of every table, column, constraint and index, as the database has it."""
    if connection.dialect.name == "sqlite":
        query = "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name"
        return [tuple(row) for row in connection.execute(text(query))]
    queries = (
        "SELECT table_name, column_name, data_type, is_nullable, column_default,"
        " col_description(format('%I', table_name)::regclass, ordinal_position)"
        " FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2",
        "SELECT conrelid::regclass::text, conname, pg_get_constraintdef(oid) FROM pg_constraint"
        " WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2",
        "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
    )
    return [[tuple(row) for row in connection.execute(text(query))] for query in queries]


async def _state(engine: AsyncEngine) -> tuple[Any, dict[str, list[str]]]:
    """Return every definition and every row of every table, the revision included."""
    async with engine.connect() as conn:
        definitions = await conn.run_sync(_definitions)
        names = await conn.run_sync(lambda sync: inspect(sync).get_table_names())
        rows = {}
        for name in names:
            whole: Any = select(literal_column("*")).select_from(table(name))
            rows[name] = sorted(str(tuple(row)) for row in await conn.execute(whole))
        return definitions, rows


async def _is_whole(engine: AsyncEngine) -> None:
    """Assert that SQLite finds nothing wrong; PostgreSQL looks at every key by itself."""
    if engine.dialect.name == "sqlite":
        async with engine.connect() as conn:
            assert (await conn.exec_driver_sql("PRAGMA integrity_check")).scalar_one() == "ok"
            assert (await conn.exec_driver_sql("PRAGMA foreign_key_check")).all() == []


async def _set_minimum(engine: AsyncEngine, name: str, value: int) -> None:
    async with engine.begin() as conn:
        await conn.execute(text(f"UPDATE {name} SET min_annotators = :value"), {"value": value})  # noqa: S608


async def _write_task(conn: AsyncConnection, chain: WorkChain, **overrides: Any) -> uuid.UUID:
    """Write another task with both of its versions; the minimum only when it is named."""
    task_id, versions = uuid.uuid4(), {"config": uuid.uuid4(), "guideline": uuid.uuid4()}
    row = {
        "id": task_id,
        "created_by_user_id": chain.scope.user_id,
        "current_config_version_id": versions["config"],
        "current_guideline_version_id": versions["guideline"],
        "sampling_value": 1,
        "name": "Another made-up task",
        "status": "draft",
        "created_at": WHEN,
        "updated_at": WHEN,
    }
    shared = {"task_id": task_id, "version_no": 1, "content_digest": "0" * 64, "created_at": WHEN}
    await write_rows(conn, "task", [row | overrides])
    config = {**shared, "id": versions["config"], "config_payload": {}}
    await write_rows(conn, "task_config_version", [config])
    guideline = {**shared, **EMPTY_GUIDELINE, "id": versions["guideline"]}
    await write_rows(conn, "task_guideline_version", [guideline])
    return task_id


async def _accepts(conn: AsyncConnection, chain: WorkChain, value: int) -> list[str]:
    """Write ``value`` into both tables, each in a savepoint; return which took it."""
    taken = []
    for name in CHECKS:
        try:
            async with conn.begin_nested():
                if name == "task":
                    await _write_task(conn, chain, min_annotators=value)
                else:
                    row = snapshot_row(chain.scope, chain.cycle_id, min_annotators=value)
                    await write_rows(conn, name, [row])
        except IntegrityError as error:
            assert CHECKS[name] in str(error.orig)
        else:
            taken.append(name)
    return taken


# --- up, down and up again --------------------------------------------------------------


async def test_one_is_accepted_and_zero_is_not(engine: AsyncEngine) -> None:
    """Scenario: 升級後可以存 1, on a connection that has read the definition before as well."""
    chain = await write_chain(engine, "one@example.test", dataset=True)
    async with engine.connect() as early:
        assert await _accepts(early, chain, 1) == []
        await early.rollback()

        await run_alembic(engine, "upgrade", REVISION)

        assert await _accepts(early, chain, 0) == []
        assert await _accepts(early, chain, 1) == [*CHECKS]
        await early.commit()
        async with engine.begin() as late:
            assert await _accepts(late, chain, 0) == []
            assert await _accepts(late, chain, 1) == [*CHECKS]
            unnamed = await _write_task(late, chain)
            stored = {
                str(row.id).replace("-", ""): row.min_annotators
                for row in await late.execute(text("SELECT id, min_annotators FROM task"))
            }
    assert stored[unnamed.hex] == 2
    assert sorted(stored.values()) == [1, 1, 2, 2]
    await _is_whole(engine)


async def test_up_down_and_up_again_changes_two_checks_and_no_row(engine: AsyncEngine) -> None:
    """Scenario: 升級與降級不動資料."""
    chain = await write_chain(engine, "no-row@example.test", dataset=True)
    before = await _state(engine)

    await run_alembic(engine, "upgrade", REVISION)
    upgraded = await _state(engine)
    await _is_whole(engine)
    await run_alembic(engine, "downgrade", BEFORE)
    downgraded = await _state(engine)
    await _is_whole(engine)
    async with engine.connect() as conn:
        assert await _accepts(conn, chain, 1) == []
    await run_alembic(engine, "upgrade", REVISION)

    assert downgraded == before
    assert await _state(engine) == upgraded
    changed = {name for name, rows in upgraded[1].items() if rows != before[1][name]}
    assert changed == {"alembic_version"}
    assert _with_one(before[0]) == _without_comments(upgraded[0])


def _with_one(definitions: Any) -> Any:
    """Return the definitions of before as they have to be afterwards: two checks and no more."""
    if ON_SQLITE:
        return [
            (*row[:3], row[3].replace("min_annotators >= 2", "min_annotators >= 1"))
            if row[1] in CHECKS
            else row
            for row in definitions
        ]
    columns, constraints, indexes = _without_comments(definitions)
    edited = [
        (*row[:2], row[2].replace("min_annotators >= 2", "min_annotators >= 1"))
        if row[1] in CHECKS.values()
        else row
        for row in constraints
    ]
    return [columns, edited, indexes]


def _without_comments(definitions: Any) -> Any:
    """Leave out the comments of the columns, two of which say the number."""
    if ON_SQLITE:
        return definitions
    columns, constraints, indexes = definitions
    return [[row[:5] for row in columns], constraints, indexes]


# --- stopping ---------------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["a draft", "a published list", "an archived task"])
async def test_a_one_stops_the_step_down(engine: AsyncEngine, kind: str) -> None:
    """Scenario: 已經有 1 時停止降級."""
    await write_chain(engine, "stop@example.test", dataset=True)
    await run_alembic(engine, "upgrade", REVISION)
    await _set_minimum(engine, "task_sample_snapshot" if kind == "a published list" else "task", 1)
    if kind == "an archived task":
        async with engine.begin() as conn:
            archived = text(
                "UPDATE task SET archived_at = created_at, archived_by_user_id = created_by_user_id"
            )
            await conn.execute(archived)
    before = await _state(engine)

    counts = "0 task.*1 sample" if kind == "a published list" else "1 task.*0 sample"
    with pytest.raises(RuntimeError, match=counts):
        await run_alembic(engine, "downgrade", BEFORE)

    assert await _state(engine) == before


@contextmanager
def _failing_at(engine: AsyncEngine, start: str) -> Iterator[None]:
    """Let every statement that starts with ``start`` fail before the database gets it."""

    def fail(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith(start):
            raise OSError("made up")

    event.listen(engine.sync_engine, "before_cursor_execute", fail)
    try:
        yield
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", fail)


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
async def test_a_step_that_fails_half_way_can_be_done_again(
    engine: AsyncEngine, direction: str
) -> None:
    """中途失敗整個回復，可以重跑: after the last change, when the revision is written down."""
    await write_chain(engine, "half-way@example.test", dataset=True)
    target = REVISION
    if direction == "downgrade":
        await run_alembic(engine, "upgrade", REVISION)
        target = BEFORE
    before = await _state(engine)

    with _failing_at(engine, "UPDATE alembic_version"), pytest.raises(OSError, match="made up"):
        await run_alembic(engine, direction, target)

    assert await _state(engine) == before
    await _is_whole(engine)
    await run_alembic(engine, direction, target)
    assert (await _state(engine))[1]["alembic_version"] == [f"('{target}',)"]


# --- the edited definition, in a SQLite file of its own ---------------------------------


@pytest.mark.parametrize("name", CHECKS)
async def test_another_definition_is_left_alone(lite_engine: AsyncEngine, name: str) -> None:
    """Scenario: 定義和預期不同時不改, also when the other table is the expected one."""
    await write_chain(lite_engine, "definition@example.test", dataset=True)
    await _respell(lite_engine, name, "(min_annotators >= 2)", "(min_annotators  >= 2)")
    before = await _state(lite_engine)

    with pytest.raises(RuntimeError, match=f"the definition of {name} is not"):
        await run_alembic(lite_engine, "upgrade", REVISION)

    await lite_engine.dispose()
    assert await _state(lite_engine) == before
    await _is_whole(lite_engine)
    await _respell(lite_engine, name, "(min_annotators  >= 2)", "(min_annotators >= 2)")


async def _respell(engine: AsyncEngine, name: str, old: str, new: str) -> None:
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA writable_schema = ON")
        await conn.exec_driver_sql(
            "UPDATE sqlite_master SET sql = replace(sql, ?, ?) WHERE name = ?", (old, new, name)
        )
        await conn.exec_driver_sql("PRAGMA writable_schema = OFF")
    await engine.dispose()


@pytest.mark.parametrize("direction", ["upgrade", "downgrade"])
async def test_a_key_that_points_nowhere_takes_everything_back(
    lite_engine: AsyncEngine, direction: str
) -> None:
    """Scenario: 外鍵檢查有問題時整個回復."""
    chain = await write_chain(lite_engine, "broken-key@example.test", dataset=True)
    target = REVISION
    if direction == "downgrade":
        await run_alembic(lite_engine, "upgrade", REVISION)
        target = BEFORE
    await _point_member(lite_engine, chain, uuid.uuid4())
    before = await _state(lite_engine)

    with pytest.raises(RuntimeError, match="a foreign key points at no row"):
        await run_alembic(lite_engine, direction, target)

    await lite_engine.dispose()
    assert await _state(lite_engine) == before
    await _point_member(lite_engine, chain, chain.scope.user_id)
    await run_alembic(lite_engine, direction, target)
    assert (await _state(lite_engine))[1]["alembic_version"] == [f"('{target}',)"]
    await _is_whole(lite_engine)


async def _point_member(engine: AsyncEngine, chain: WorkChain, user_id: uuid.UUID) -> None:
    """Let the membership name this account, on a connection that looks at no key."""
    async with engine.connect() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys = OFF")
        await conn.exec_driver_sql(
            "UPDATE task_membership SET user_id = ? WHERE id = ?",
            (user_id.hex, chain.scope.membership_id.hex),
        )
        await conn.commit()
        await conn.exec_driver_sql("PRAGMA foreign_keys = ON")
