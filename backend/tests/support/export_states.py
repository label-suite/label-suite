"""One export in every state a download can meet, for the tests of who is told what (#769)."""

import uuid
from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utc_now
from app.modules.task.export_files import ExportFileStore
from tests.support.task_exports import ExportTask, add_export, add_leader, record, set_member

__all__ = ["EXPIRED_AFTER", "add_former_leader", "every_state", "lose_file"]

EXPIRED_AFTER = timedelta(days=30)


async def add_former_leader(db: AsyncSession, task: ExportTask, email: str) -> uuid.UUID:
    """Write a leader who has been removed from the task; his exports are revoked."""
    former = await add_leader(db, task.task_id, email)
    await set_member(db, task, former, "removed")
    return former


async def lose_file(
    db: AsyncSession, task: ExportTask, files: ExportFileStore, export_id: uuid.UUID
) -> None:
    """Delete the file of an export behind the back of its record."""
    files.delete(task.task_id, (await record(db, export_id))["artifact_ref"])


async def every_state(
    db: AsyncSession, task: ExportTask, files: ExportFileStore
) -> dict[str, uuid.UUID]:
    """Write one export per state; ``missing`` is an identifier without a record."""
    former = await add_former_leader(db, task, "former-leader@example.com")
    gone = await add_export(db, task, files)
    await lose_file(db, task, files, gone)
    return {
        "ready": await add_export(db, task, files),
        "processing": await add_export(db, task),
        "failed": await add_export(db, task, failure_code="store_failed"),
        "expired": await add_export(db, task, files, at=utc_now() - EXPIRED_AFTER),
        "revoked": await add_export(db, task, files, requested_by=former),
        "source deleted": await add_export(db, task, files, source_deleted=True),
        "gone": gone,
        "missing": uuid.uuid4(),
    }
