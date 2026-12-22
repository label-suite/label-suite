"""The dataset module's daily job (backend-agent-rules B9).

``sweep_orphan_dataset_files`` takes no argument, returns nothing and is not retried: the next
day's run starts over. Its one log line holds counts only, never a path, an object key, a
dataset or a file name (security-agent-rules S9).
"""

import logging
from typing import Any

from celery import Task, shared_task

from app.core.celery_app import settings_of, worker_session
from app.core.upload_listing import UploadListing
from app.core.upload_storage import UploadStorage
from app.modules.dataset.service.orphan_files import OrphanFileOutcome, OrphanFileService

__all__ = ["SWEEP_ORPHAN_DATASET_FILES", "sweep_line", "sweep_orphan_dataset_files"]

SWEEP_ORPHAN_DATASET_FILES = f"{__name__}.sweep_orphan_dataset_files"
"""The registered name of the daily clean-up."""

_log = logging.getLogger(__name__)


def sweep_line(outcome: OrphanFileOutcome) -> str:
    """Return the run's fixed, count-only log line."""
    complete = "true" if outcome.complete else "false"
    return (
        f"datasetFileSweep seen={outcome.seen} deleted={outcome.deleted} "
        f"failed={outcome.failed} complete={complete}"
    )


@shared_task(bind=True, ignore_result=True, name=SWEEP_ORPHAN_DATASET_FILES)
def sweep_orphan_dataset_files(self: Task[Any, Any]) -> None:
    """Delete stored dataset files older than a day that no batch refers to.

    Raises:
        RuntimeError: The worker was assembled without validated settings.
        sqlalchemy.exc.SQLAlchemyError: The references could not be read.
    """
    settings = settings_of(self.app)
    if settings is None:
        raise RuntimeError("worker_settings_missing")
    root = settings.upload_storage_root
    with worker_session(self.app) as db:
        outcome = OrphanFileService(
            db, storage=UploadStorage(root), listing=UploadListing(root)
        ).sweep()
    _log.info(sweep_line(outcome))
