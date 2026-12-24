"""Making an export in a background job (export-files system-design §存檔與收尾).

The same steps as in a request, on the worker's sync session; see ``export_storing``.
"""

import uuid

from sqlalchemy.orm import Session

from app.core.audit import AuditActor
from app.core.clock import Clock, utc_now
from app.modules.task.export_files import ExportFileStore
from app.modules.task.export_rules import ExportContent, ExportResult, PendingExport
from app.modules.task.service.export_storing import ExportStoring

__all__ = ["TaskExportWorkerService"]


class TaskExportWorkerService:
    """Reads what an export is to hold and stores it, on a job's session.

    Args:
        db: The job's sync session; committed. It must hold nothing uncommitted.
        files: The store of the files.
        clock: The current UTC time.
    """

    def __init__(self, db: Session, files: ExportFileStore, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._storing = ExportStoring(files, clock)

    def load(self, export_id: uuid.UUID) -> PendingExport | None:
        """Return what an export was asked to hold, or ``None`` when the job has nothing to do.

        Raises:
            ValueError: There is no such export.
        """
        return self._storing.load(self._db, export_id)

    def store(
        self, export_id: uuid.UUID, content: ExportContent, actor: AuditActor
    ) -> ExportResult:
        """Store the file of an export; see ``TaskExportService.store``."""
        found = self._storing.prepare(self._db, export_id, content, actor)
        if isinstance(found, ExportResult):
            return found
        file = self._storing.write(found, content)
        return self._storing.settle(file, self._storing.finish(self._db, found, file))

    def fail(self, export_id: uuid.UUID, code: str) -> bool:
        """Fail an export; see ``TaskExportService.fail``."""
        return self._storing.fail(self._db, export_id, code)
