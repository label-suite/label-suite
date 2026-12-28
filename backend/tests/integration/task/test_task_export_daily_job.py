"""The clean-up as a daily job: triggered alone, failing, and during a download (7.3)."""

import asyncio
import logging
import subprocess
import sys
import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import Engine, event, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.core.celery_app import create_celery_app
from app.core.clock import utc_now
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import expiry_of
from app.modules.task.models import TaskExport
from app.modules.task.tasks import CLEAN_UP_TASK_EXPORTS_TASK
from tests.conftest import ALLOWED_ORIGIN, make_test_settings
from tests.integration.uvicorn_process import BACKEND_DIR, scrubbed_env
from tests.support.browser import Browser
from tests.support.export_cleanup import batch_of, leave_batch, lock, unlock
from tests.support.export_queue import half_way
from tests.support.task_authz import assert_status
from tests.support.task_exports import (
    NAME,
    ExportTask,
    add_export,
    app_files,
    export_task,
    fetch,
    record,
    signed_in,
    stored,
)

pytestmark = pytest.mark.integration

MONTH = timedelta(days=30)


@pytest.fixture
def files(app: FastAPI) -> ExportFileStore:
    return app_files(app)


@pytest.fixture
async def task(audit_db: AsyncSession) -> ExportTask:
    return await export_task(audit_db)


def _run_the_command(tmp_path: Path, root: Path) -> str:
    """Trigger only this job as whoever runs the platform does; return what it logged."""
    env = scrubbed_env(
        tmp_path,
        ALLOWED_ORIGIN,
        SQLITE_PATH=str(tmp_path / "test.db"),
        UPLOAD_STORAGE_ROOT=str(root),
        CELERY_TASK_ALWAYS_EAGER="true",
    )
    done = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [
            *(sys.executable, "-m", "app.scripts.run_daily_jobs"),
            *("--job", "clean_up_task_exports"),
        ],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        check=False,
        timeout=60,
    )
    assert done.returncode == 0, done.stderr
    return done.stderr


def _run_the_job(tmp_path: Path) -> Any:
    """Run the job as a worker does, in this process."""
    worker = create_celery_app(make_test_settings(tmp_path))
    return worker.tasks[CLEAN_UP_TASK_EXPORTS_TASK].apply()


async def test_the_command_runs_this_job_alone(
    audit_db: AsyncSession,
    migrated_engine: AsyncEngine,
    task: ExportTask,
    files: ExportFileStore,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenarios: 每日清理不經端點觸發, 清理的紀錄只有計數. The command runs jobs itself on the
    Lite tier only; with PostgreSQL it hands them to a worker, so there the job is run directly."""
    expired = [await add_export(audit_db, task, files, at=utc_now() - MONTH) for _ in range(3)]
    overdue = await add_export(audit_db, task, at=utc_now() - timedelta(hours=1))
    leave_batch(files.root, task.task_id, 25)
    stuck = await batch_of(audit_db, files.root, expired[0])
    lock(stuck)

    if migrated_engine.dialect.name == "sqlite":
        output = await asyncio.to_thread(_run_the_command, tmp_path, files.root)
        assert output.count("dailyJob=") == output.count("dailyJob=clean_up_task_exports ") > 0
        assert "dailyJobsTriggered=clean_up_task_exports mode=in_process" in output
    else:
        with caplog.at_level(logging.INFO, logger="app"):
            assert _run_the_job(tmp_path).successful()
        output = caplog.text
    unlock(stuck)

    line = "exportCleanup overdue=1 files=2 records=0 orphans=1 failed=1 complete=false"
    assert output.count("exportCleanup") == output.count(line) == 1
    assert output.count(f"export {expired[0]} file not deleted") == 1
    for secret in (NAME, str(files.root), str(task.task_id), task.task_id.hex, stuck.name):
        assert secret not in output
    assert (await record(audit_db, overdue))["failure_code"] == "overdue"
    assert len(stored(files.root)) == 1


async def test_a_database_error_makes_the_job_fail_after_the_other_steps(
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Scenario: 其中一步資料庫出錯 (the job)."""
    expired = await add_export(audit_db, task, files, at=utc_now() - MONTH)

    def refuse(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if statement.startswith("SELECT task_export.id") and "requested_at <=" in statement:
            raise OperationalError("CANARY", {}, Exception("CANARY-database"))

    event.listen(Engine, "before_cursor_execute", refuse)
    try:
        with caplog.at_level(logging.INFO, logger="app"):
            result = _run_the_job(tmp_path)
    finally:
        event.remove(Engine, "before_cursor_execute", refuse)

    assert result.failed()
    assert isinstance(result.result, OperationalError)
    line = "exportCleanup overdue=0 files=1 records=0 orphans=0 failed=0 complete=false"
    assert line in caplog.text
    assert (await record(audit_db, expired))["artifact_ref"] is None


async def test_a_file_deleted_while_it_is_received_arrives_whole(
    app: FastAPI,
    audit_client: httpx.AsyncClient,
    audit_db: AsyncSession,
    task: ExportTask,
    files: ExportFileStore,
    tmp_path: Path,
) -> None:
    """Scenario: 收到一半時檔案被清掉."""
    body = bytes(range(256)) * 4_096
    export_id = await add_export(audit_db, task, files, body=body)
    other = await signed_in(audit_client, "other-one@example.com")

    async def expire_and_clean_up() -> None:
        await _expire(audit_db, export_id)
        assert (await asyncio.to_thread(_run_the_job, tmp_path)).successful()
        assert stored(files.root) == []

    transport = httpx.ASGITransport(app=half_way(app, expire_and_clean_up))
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        receiving = Browser(client)
        receiving.cookies = dict(other.cookies)
        response = await fetch(receiving, task, export_id)

    assert (response.status_code, response.content) == (200, body)
    assert (await record(audit_db, export_id))["artifact_ref"] is None
    assert_status(await fetch(other, task, export_id), 409, "TASK_EXPORT_EXPIRED")


async def _expire(db: AsyncSession, export_id: uuid.UUID) -> None:
    old = utc_now() - MONTH
    await db.execute(
        update(TaskExport)
        .where(TaskExport.id == export_id)
        .values(exported_at=old, expires_at=expiry_of(old))
    )
    await db.commit()
