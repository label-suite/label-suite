"""Rows of the two export tables for the schema tests, written directly (export-files group 4)."""

import uuid
from datetime import timedelta
from typing import Any

from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.models import TaskExport, TaskExportRun
from tests.integration.annotation_work_rows import WHEN, WorkChain

__all__ = ["FAILED", "READY", "covered_run", "export_row", "write_export"]

READY: dict[str, Any] = {
    "status": "ready",
    "exported_at": WHEN,
    "completed_at": WHEN,
    "row_count": 0,
    "original_filename": "T-001-json.json",
    "artifact_ref": f"{'a' * 32}-{'b' * 32}",
    "artifact_sha256": "c" * 64,
    "artifact_size_bytes": 0,
    "expires_at": WHEN + timedelta(days=30),
}
"""What turns a row into one that can be downloaded; no rows and no bytes are valid."""

FAILED: dict[str, Any] = {
    "status": "failed",
    "completed_at": WHEN,
    "failure_code": "store_failed",
}


def export_row(chain: WorkChain, **overrides: Any) -> dict[str, Any]:
    """Return a complete, valid export of the chain's task that is still processing."""
    return {
        "id": uuid.uuid4(),
        "task_id": chain.scope.task_id,
        "requested_by_user_id": chain.scope.user_id,
        "requested_at": WHEN,
        "status": "processing",
        "is_background": False,
        "export_format": "json",
        "export_format_version": 1,
        "conditions_version": 1,
        "conditions_snapshot": {"zeta": 1.0, "alpha": "文字"},
        "scope_type": "task",
        "export_type": "all",
        "request_idempotency_key": uuid.uuid4(),
        "request_digest": "d" * 64,
    } | overrides


def covered_run(chain: WorkChain, export_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    """Return the row that puts the chain's run into an export, in the first place."""
    return {
        "export_id": export_id,
        "run_id": chain.run_id,
        "task_id": chain.scope.task_id,
        "position": 1,
    } | overrides


async def write_export(
    engine: AsyncEngine, row: dict[str, Any], *runs: dict[str, Any]
) -> uuid.UUID:
    """Write and commit an export with the runs it covers; return its identifier."""
    async with engine.begin() as conn:
        await conn.execute(insert(TaskExport), [row])
        if runs:
            await conn.execute(insert(TaskExportRun), list(runs))
    export_id: uuid.UUID = row["id"]
    return export_id
