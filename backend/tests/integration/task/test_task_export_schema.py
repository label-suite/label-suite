"""What the database itself refuses in the two export tables (export-files 4.2).

Spec ``database-migration`` 「匯出的兩張表在兩種資料庫上可升可降」. The rows are written directly;
which of them the services write is tested with the services.
"""

import uuid
from datetime import timedelta
from typing import Any

import pytest
from sqlalchemy import delete, func, insert, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import TaskExport, TaskExportRun, TaskRun
from tests.integration.annotation_work_rows import (
    WHEN,
    WorkChain,
    run_row,
    snapshot_row,
    write_chain,
)
from tests.integration.export_rows import FAILED, READY, covered_run, export_row, write_export
from tests.integration.revision_rows import write_rows

pytestmark = pytest.mark.integration

LATER = WHEN + timedelta(days=1)


async def _chain(engine: AsyncEngine, name: str = "one") -> WorkChain:
    return await write_chain(engine, f"export-{name}@example.test", dataset=True)


async def _second_run(engine: AsyncEngine, chain: WorkChain) -> uuid.UUID:
    """Write an official run of the same task."""
    snapshot = snapshot_row(chain.scope, chain.cycle_id)
    run = run_row(
        chain.scope,
        chain.cycle_id,
        None,
        snapshot["id"],
        run_type="official_run",
        publication_idempotency_key=uuid.uuid4().hex,
    )
    async with engine.begin() as conn:
        await write_rows(conn, "task_sample_snapshot", [snapshot])
        await write_rows(conn, "task_run", [run])
    run_id: uuid.UUID = run["id"]
    return run_id


async def _counts(engine: AsyncEngine) -> tuple[int, int, int]:
    async with engine.connect() as conn:
        found = [
            await conn.scalar(select(func.count()).select_from(model))
            for model in (TaskExport, TaskExportRun, TaskRun)
        ]
    exports, covered, runs = found
    return exports or 0, covered or 0, runs or 0


@pytest.mark.parametrize("stored", [{}, READY, READY | {"artifact_ref": None}, FAILED])
async def test_every_status_can_be_written(
    work_engine: AsyncEngine, stored: dict[str, Any]
) -> None:
    """Processing, ready, ready with the file deleted, and failed."""
    chain = await _chain(work_engine)
    row = export_row(chain, **stored)

    await write_export(work_engine, row, covered_run(chain, row["id"]))

    async with work_engine.connect() as conn:
        found = (await conn.execute(select(TaskExport.__table__))).one()._mapping
    assert {name: found[name] for name in row} == row
    assert list(found["conditions_snapshot"]) == ["zeta", "alpha"]


@pytest.mark.parametrize(
    "wrong",
    [
        pytest.param({"status": "pending"}, id="status"),
        pytest.param({"export_format": "csv"}, id="format"),
        pytest.param({"export_type": "some"}, id="type"),
        pytest.param({"scope_type": "all"}, id="scope"),
        pytest.param({"export_format_version": 0}, id="format version"),
        pytest.param({"conditions_version": 0}, id="conditions version"),
        pytest.param(READY | {"row_count": -1}, id="rows"),
        pytest.param(READY | {"artifact_size_bytes": -1}, id="size"),
        pytest.param(READY | {"expires_at": WHEN}, id="ends when it begins"),
        pytest.param({"completed_at": LATER}, id="processing and completed"),
        pytest.param(READY | {"original_filename": None}, id="ready without a name"),
        pytest.param(FAILED | {"artifact_ref": READY["artifact_ref"]}, id="failed with a file"),
        pytest.param(FAILED | {"failure_code": None}, id="failed without a code"),
        pytest.param(READY | {"failure_code": "too_large"}, id="ready with a code"),
        pytest.param({"conditions_snapshot": None}, id="no conditions"),
    ],
)
async def test_values_that_make_no_sense_are_refused(
    work_engine: AsyncEngine, wrong: dict[str, Any]
) -> None:
    """Scenario: 匯出的表擋下不合法的值, the first fifteen."""
    chain = await _chain(work_engine)

    with pytest.raises(IntegrityError):
        await write_export(work_engine, export_row(chain, **wrong))

    assert await _counts(work_engine) == (0, 0, 1)


async def test_the_place_of_a_run_starts_at_one(work_engine: AsyncEngine) -> None:
    """Scenario: 匯出的表擋下不合法的值, the sixteenth."""
    chain = await _chain(work_engine)
    row = export_row(chain)

    with pytest.raises(IntegrityError):
        await write_export(work_engine, row, covered_run(chain, row["id"], position=0))

    assert await _counts(work_engine) == (0, 0, 1)


async def test_a_retry_key_is_used_once(work_engine: AsyncEngine) -> None:
    """Scenario: 匯出的表擋下重複與跨任務的引用, the first."""
    chain = await _chain(work_engine)
    row = export_row(chain)
    await write_export(work_engine, row)

    with pytest.raises(IntegrityError):
        await write_export(
            work_engine,
            export_row(chain, request_idempotency_key=row["request_idempotency_key"]),
        )

    assert await _counts(work_engine) == (1, 0, 1)


async def test_the_runs_of_an_export_differ_and_are_of_its_task(work_engine: AsyncEngine) -> None:
    """Scenario: 匯出的表擋下重複與跨任務的引用, the other three."""
    chain, other = await _chain(work_engine), await _chain(work_engine, "other")
    second = await _second_run(work_engine, chain)
    row = export_row(chain)
    await write_export(work_engine, row, covered_run(chain, row["id"]))

    for wrong in (
        {"position": 2},
        {"run_id": second},
        {"run_id": other.run_id, "position": 2},
        {"run_id": other.run_id, "task_id": other.scope.task_id, "position": 2},
    ):
        with pytest.raises(IntegrityError):
            async with work_engine.begin() as conn:
                added = covered_run(chain, row["id"], **wrong)
                await conn.execute(insert(TaskExportRun), [added])

    assert await _counts(work_engine) == (1, 1, 3)


async def test_deleting_an_export_takes_its_runs_from_the_list_and_nothing_else(
    work_engine: AsyncEngine,
) -> None:
    """Scenario: 刪掉匯出記錄時納入的回合跟著刪."""
    chain = await _chain(work_engine)
    second = await _second_run(work_engine, chain)
    gone, kept = export_row(chain), export_row(chain)
    await write_export(
        work_engine,
        gone,
        covered_run(chain, gone["id"]),
        covered_run(chain, gone["id"], run_id=second, position=2),
    )
    await write_export(work_engine, kept, covered_run(chain, kept["id"], run_id=second))

    async with work_engine.begin() as conn:
        await conn.execute(delete(TaskExport).where(TaskExport.id == gone["id"]))

    assert await _counts(work_engine) == (1, 1, 2)
    with pytest.raises(IntegrityError, match=r"(?i)foreign key"):
        async with work_engine.begin() as conn:
            await conn.execute(delete(TaskRun).where(TaskRun.id == second))
    assert await _counts(work_engine) == (1, 1, 2)
