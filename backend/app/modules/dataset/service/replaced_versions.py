"""Deleting the content of a version that was replaced and never used (#1295 §先後與失敗).

It works in the transaction of its caller, who deletes the files and commits. Until then the
version is sealed for everybody else, with all of its content.
"""

import uuid
from datetime import datetime

from sqlalchemy import Select
from sqlalchemy.orm import Session

from app.core.audit import AuditActor, AuditEntry, AuditRecorder
from app.modules.dataset.errors import DatasetContentLeftError
from app.modules.dataset.repository import ReplacedVersionRepository, VersionUsage
from app.modules.dataset.repository.private_items import PrivateItemEraser
from app.modules.dataset.repository.replaced_versions import ReplacedVersion
from app.modules.dataset.service.drafts import DiscardedFiles

__all__ = ["ReplacedVersionService", "VersionUsage"]


class ReplacedVersionService:
    """Finds replaced versions and empties them; never commits and touches no file.

    Args:
        db: The worker's session.
        usage: Who uses versions; the module that calls knows it.
    """

    def __init__(self, db: Session, usage: VersionUsage) -> None:
        self._db = db
        self._usage = usage
        self._versions = ReplacedVersionRepository(db)
        self._private = PrivateItemEraser(db)

    def candidates(
        self, *, after: uuid.UUID | None, through: uuid.UUID | None, limit: int
    ) -> list[uuid.UUID]:
        """Return versions whose content may go, by identifier, from ``after`` to ``through``."""
        found = self._versions.replaced(self._usage, after=after, through=through, limit=limit)
        return [version.version_id for version in found]

    def items_in_parts(self, version_id: uuid.UUID, size: int) -> list[Select[uuid.UUID]]:
        """Return queries that select the items of a version whose content may go, part by part.

        For what another module keeps about each item and deletes before the content. Once the
        four conditions hold they always will, so it is enough to look at them here.

        Args:
            version_id: The version, not trusted: it may be any.
            size: The most rows of a source file in one part.

        Returns:
            One query of identifiers for each part; none when the version stays.
        """
        if not self._versions.replaced(self._usage, only=version_id):
            return []
        return self._versions.items_in_parts(version_id, size)

    def delete_content(self, version_id: uuid.UUID, now: datetime) -> DiscardedFiles | None:
        """Delete everything below a version and leave its record, when all conditions hold.

        The dataset is locked first and the conditions are looked at after it, so of two
        deletions the later one finds nothing to do, and no version that is being made can
        share a file unnoticed. The database looks at the conditions again by itself.

        Side effects, all in the caller's transaction:
            The rows of the version are deleted, its state, digests and time change, and one
            audit record is written, by the system.

        Args:
            version_id: The version, not trusted: it may be any.
            now: The one time of the operation.

        Returns:
            The files no other version of the dataset refers to, for the caller to delete
            before it commits, or ``None`` when the version stays and nothing was changed.

        Raises:
            DatasetContentLeftError: Something below the version is still there. The caller rolls
                back; a version that says it has no content is never looked at again.
            sqlalchemy.exc.SQLAlchemyError: The database failed or refused; the caller rolls back.
        """
        self._versions.lock_dataset(version_id)
        found = self._versions.replaced(self._usage, only=version_id)
        if not found:
            return None
        [version] = found
        files = DiscardedFiles.unshared(
            version.dataset_id,
            self._versions.file_references(version.dataset_id, version_id, inside=True),
            self._versions.file_references(version.dataset_id, version_id, inside=False),
        )
        self._versions.mark_deleted(version_id, now)
        self._private.delete_all(version_id)
        self._versions.delete_public(version_id)
        if self._private.rows_left(version_id) or self._versions.rows_left(version_id):
            raise DatasetContentLeftError
        self._record(version, now)
        self._db.flush()
        return files

    def _record(self, version: ReplacedVersion, now: datetime) -> None:
        AuditRecorder(clock=lambda: now).record(
            self._db,
            AuditEntry(
                action="dataset_version.content_deleted",
                target_type="dataset_version",
                target_id=str(version.version_id),
                actor=AuditActor.system(),
                task_id=version.task_id,
                details={"version_no": version.version_no},
            ),
        )
