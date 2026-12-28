"""The revision of the export tables, up and down (export-files 4.2; clarification R16).

Spec ``database-migration`` 「匯出的兩張表在兩種資料庫上可升可降」. PostgreSQL runs share one
database, so every test starts with ``downgrade base`` and ends with the rows deleted and
``upgrade head``. The files are made with the real storage below ``tmp_path``.
"""

import io
import os
from collections.abc import AsyncIterator, Callable
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.script import ScriptDirectory
from sqlalchemy import Connection, Table, inspect, literal_column, select, table, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.clock import utc_now
from app.core.db import Base
from app.core.upload_storage import UploadPolicy, UploadScope, UploadStorage
from app.modules.task.models import TaskExport, TaskExportRun
from tests.conftest import alembic_config, run_alembic
from tests.integration.annotation_work_rows import WorkChain, write_chain
from tests.integration.conftest import clear_accounts
from tests.integration.export_rows import READY, covered_run, export_row, write_export

pytestmark = pytest.mark.integration

PARENT_REVISION = "e5a8c1d74f20"
EXPORT_REVISION = "671e782c4693"
TABLES: tuple[Table, ...] = tuple(
    Base.metadata.tables[model.__tablename__] for model in (TaskExport, TaskExportRun)
)
NAMES = frozenset(each.name for each in TABLES)
ANYTHING = UploadPolicy(64, {".json": "application/json"}, lambda _stream, _type: True)


def test_the_revision_sits_on_the_guideline_confirmation() -> None:
    script = ScriptDirectory.from_config(alembic_config())
    revision = script.get_revision(EXPORT_REVISION)

    assert len(script.get_heads()) == 1
    assert revision is not None
    assert revision.down_revision == PARENT_REVISION


@pytest.fixture
async def export_engine(db_engine: AsyncEngine) -> AsyncIterator[AsyncEngine]:
    """Yield the test database at an empty head and leave it at an empty head."""
    await run_alembic(db_engine, "downgrade", "base")
    await run_alembic(db_engine, "upgrade", "head")
    try:
        yield db_engine
    finally:
        await clear_accounts(db_engine)
        await run_alembic(db_engine, "downgrade", "base")
        await run_alembic(db_engine, "upgrade", "head")


@pytest.fixture
def root(tmp_path: Path) -> Path:
    """A private storage root that is there and empty."""
    directory = tmp_path / "uploads"
    directory.mkdir(mode=0o700)
    return directory


type State = tuple[dict[str, Any], dict[str, set[str]], str]


async def _state(engine: AsyncEngine) -> State:
    """Return the shape and the rows of every table and the revision, as the database has them."""

    def shapes(connection: Connection) -> dict[str, Any]:
        inspector = inspect(connection)
        found: dict[str, Any] = {}
        for name in inspector.get_table_names():
            items: list[Any] = [
                inspector.get_pk_constraint(name),
                *inspector.get_foreign_keys(name),
                *inspector.get_unique_constraints(name),
                *inspector.get_check_constraints(name),
                *inspector.get_indexes(name),
            ]
            columns = inspector.get_columns(name)
            found[name] = (
                [(c["name"], str(c["type"]), c["nullable"]) for c in columns],
                {item["name"] for item in items},
            )
        return found

    async with engine.connect() as conn:
        shape = await conn.run_sync(shapes)
        rows = {
            name: {
                str(tuple(row))
                for row in await conn.execute(select(literal_column("*")).select_from(table(name)))
            }
            for name in shape
        }
        revision = await conn.scalar(text("SELECT version_num FROM alembic_version"))
    del rows["alembic_version"]
    return shape, rows, str(revision)


async def _step_down(engine: AsyncEngine, root: Path) -> None:
    """Take back the revision, looking at this storage."""

    def step(connection: Connection) -> None:
        config = alembic_config(connection, upload_storage_root=root)
        command.downgrade(config, PARENT_REVISION)

    async with engine.begin() as conn:
        await conn.run_sync(step)


async def _chain(engine: AsyncEngine) -> WorkChain:
    return await write_chain(engine, "export-migration@example.test", dataset=True)


async def test_head_adds_two_empty_tables_and_changes_nothing_else(
    export_engine: AsyncEngine, root: Path
) -> None:
    """Scenario: 升到最新後有兩張匯出表且沒有資料."""
    await _chain(export_engine)
    await _step_down(export_engine, root)
    before, rows_before, _ = await _state(export_engine)
    await run_alembic(export_engine, "upgrade", EXPORT_REVISION)
    after, rows, revision = await _state(export_engine)

    assert revision == EXPORT_REVISION
    assert after.keys() - before.keys() == NAMES
    assert {name: rows.pop(name) for name in NAMES} == dict.fromkeys(NAMES, set())
    assert rows == rows_before
    assert {name: shape for name, shape in after.items() if name not in NAMES} == before
    for each in TABLES:
        columns, names = after[each.name]
        assert [(name, nullable) for name, _, nullable in columns] == [
            (column.name, column.nullable) for column in each.c
        ]
        assert names - {None} == {str(constraint.name) for constraint in each.constraints}
        assert max(map(len, names)) <= 63
        assert all([each.comment, *(column.comment for column in each.c)])


async def test_without_an_export_it_goes_down_and_up_again(
    export_engine: AsyncEngine, root: Path
) -> None:
    """Scenario: 沒有匯出時可以還原與再升級, with the empty directory of a task left over."""
    await _chain(export_engine)
    await run_alembic(export_engine, "downgrade", EXPORT_REVISION)
    (root / "task-export" / ("a" * 32)).mkdir(mode=0o700, parents=True)
    (root / "task-export").chmod(0o700)
    shape, rows, _ = await _state(export_engine)

    await _step_down(export_engine, root)

    down, rows_down, revision = await _state(export_engine)
    assert revision == PARENT_REVISION
    assert shape.keys() - down.keys() == NAMES
    assert rows_down == {name: found for name, found in rows.items() if name not in NAMES}
    await run_alembic(export_engine, "upgrade", EXPORT_REVISION)
    assert (await _state(export_engine))[:2] == (shape, rows)


async def test_an_export_stops_the_downgrade(export_engine: AsyncEngine, root: Path) -> None:
    """Scenario: 有匯出記錄時停止降級."""
    chain = await _chain(export_engine)
    row = export_row(chain, **READY)
    await write_export(export_engine, row, covered_run(chain, row["id"]))
    file = _store(root)
    before = await _state(export_engine)

    with pytest.raises(RuntimeError, match=r"there are 1 export\(s\).*leave their files behind"):
        await _step_down(export_engine, root)

    assert await _state(export_engine) == before
    assert _entries(file) != []


def _entries(directory: Path) -> list[Path]:
    return sorted(directory.rglob("*"))


def _store(root: Path, *, hours: int = 0, publish: bool = True, space: str = "task-export") -> Path:
    """Store a file as an export does, last changed so long ago; return its batch directory."""
    batch = UploadStorage(root).begin(UploadScope(space, "b" * 32))
    key = batch.stage(io.BytesIO(b"[]"), "made-up.json", ANYTHING).object_key
    if publish:
        batch.publish()
    directory = root / space / ("b" * 32) / key.partition("-")[0]
    moment = (utc_now() - timedelta(hours=hours)).timestamp()
    for entry in (*sorted(directory.rglob("*"), reverse=True), directory):
        os.utime(entry, (moment, moment))
    return directory


@pytest.mark.parametrize(
    "store",
    [
        pytest.param(lambda root: _store(root), id="just stored"),
        pytest.param(lambda root: _store(root, hours=25), id="stored a day ago"),
        pytest.param(lambda root: _store(root, publish=False), id="stored in part"),
    ],
)
async def test_a_file_without_a_record_stops_the_downgrade(
    export_engine: AsyncEngine, root: Path, store: Callable[[Path], Path]
) -> None:
    """Scenario: 沒有匯出記錄但有沒人用的檔案時停止降級."""
    await _chain(export_engine)
    batch = store(root)
    other = _store(root, hours=25, space="guideline")
    before, entries = await _state(export_engine), _entries(root)

    with pytest.raises(RuntimeError, match=r"holds 1 batch\(es\)") as caught:
        await _step_down(export_engine, root)

    assert "stop the API and the worker, delete what is below task-export" in str(caught.value)
    assert (await _state(export_engine), _entries(root)) == (before, entries)

    UploadStorage(root).delete_batch(UploadScope("task-export", "b" * 32), batch.name)
    await _step_down(export_engine, root)
    assert (await _state(export_engine))[2] == PARENT_REVISION
    assert _entries(other) != []


def _gone(root: Path) -> None:
    root.rmdir()


def _open_to_others(root: Path) -> None:
    root.chmod(0o755)


def _open_namespace(root: Path) -> None:
    (root / "task-export").mkdir()
    (root / "task-export").chmod(0o755)


def _a_link(root: Path) -> None:
    root.rename(root.with_name("moved"))
    root.symlink_to(root.with_name("moved"), target_is_directory=True)


def _unreadable(root: Path) -> None:
    (root / "task-export").mkdir(mode=0o700)
    (root / "task-export").chmod(0o000)


@pytest.mark.parametrize("breaks", [_gone, _open_to_others, _open_namespace, _a_link, _unreadable])
async def test_a_storage_that_cannot_be_read_stops_the_downgrade(
    export_engine: AsyncEngine, root: Path, breaks: Callable[[Path], None]
) -> None:
    """Scenario: 儲存讀不到時停止降級."""
    await _chain(export_engine)
    breaks(root)
    before = await _state(export_engine)

    try:
        with pytest.raises(RuntimeError, match="the upload storage cannot be read") as caught:
            await _step_down(export_engine, root)
    finally:
        if (root / "task-export").exists():
            (root / "task-export").chmod(0o700)

    assert str(root) not in str(caught.value)
    assert await _state(export_engine) == before
