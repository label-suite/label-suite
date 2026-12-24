"""Deleting what a change of the source files leaves behind (#1295 system-design §先後與失敗).

A draft that got other files is only ever bound to the new version. When no run used the old one,
nobody can read it any more, so its content goes: first the rows, then the files, and only then
the commit. Whatever fails, the version is still sealed and the daily run does it all again.
"""

import enum
import uuid
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.core.clock import Clock, utc_now
from app.core.upload_storage import UploadStorage
from app.modules.dataset.service import ReplacedVersionService, VersionUsage
from app.modules.task.repository.dataset_usage import dataset_usage

__all__ = ["DatasetRemovalService", "RemovalOutcome", "RemovalResult"]


class RemovalResult(enum.StrEnum):
    """What became of a version."""

    DELETED = "deleted"
    KEPT = "kept"


@dataclass(frozen=True)
class RemovalOutcome:
    """What one deletion did.

    Attributes:
        result: Whether the content is gone or the version stays.
        files: How many stored files were deleted.
    """

    result: RemovalResult
    files: int = 0


class DatasetRemovalService:
    """Deletes the content of replaced versions; owns the transaction of each.

    Args:
        db: The worker's session.
        storage: Where the source files and the supporting documents are.
        clock: Returns the current UTC time; tests set it.
    """

    def __init__(self, db: Session, storage: UploadStorage, *, clock: Clock = utc_now) -> None:
        self._db = db
        self._storage = storage
        self._clock = clock
        self._versions = ReplacedVersionService(db, VersionUsage(*dataset_usage()))

    def remove(self, version_id: uuid.UUID) -> RemovalOutcome:
        """Delete the content of a version if it was replaced and no run used it.

        The rows go before the files, because then the database has already agreed. The commit
        comes last: a version that says it has no content has none, not even a file.

        Args:
            version_id: The version; every condition is looked at again.

        Returns:
            What became of it. A version that stays was not changed at all.

        Raises:
            DatasetContentLeftError, UploadStorageError, sqlalchemy.exc.SQLAlchemyError: It
                failed and was rolled back; the version is sealed and has all of its rows, but
                some of its files may be gone. Doing it again is safe and finishes it.
        """
        try:
            files = self._versions.delete_content(version_id, self._clock())
            if files is None:
                self._db.rollback()
                return RemovalOutcome(RemovalResult.KEPT)
            files.delete(self._storage)
            self._db.commit()
        except BaseException:
            self._db.rollback()
            raise
        return RemovalOutcome(RemovalResult.DELETED, files.count)
