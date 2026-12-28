"""Finding the versions whose content may go, and deleting it (#1295; system-design §哪些版本).

One query decides what may be deleted, for the job after a change of the files and for the daily
one. The triggers of the database look at the same four conditions again when the state changes.
Who still uses a version belongs to another module, which hands its two queries in.

Nothing here commits, and no content is read.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import Select, func, select, update
from sqlalchemy.orm import Session, aliased

from app.modules.dataset.models import Dataset, DatasetImportBatch, DatasetItem, DatasetVersion
from app.modules.dataset.repository.drafts import (
    FileReference,
    file_references_of,
    public_deletions,
)

__all__ = ["ReplacedVersion", "ReplacedVersionRepository", "VersionUsage"]


@dataclass(frozen=True)
class VersionUsage:
    """Who uses dataset versions, as two queries of the module that knows.

    Attributes:
        bound: Selects ``dataset_version_id`` and ``task_id`` of every task that is bound to a
            version, archived tasks included; never ``NULL``.
        published: Selects the ``dataset_version_id`` of every cycle of a run, open or closed.
    """

    bound: Select[*tuple[Any, ...]]
    published: Select[*tuple[Any, ...]]


@dataclass(frozen=True)
class ReplacedVersion:
    """A version whose content may go.

    Attributes:
        version_id: The version.
        dataset_id: Its dataset.
        version_no: Its number.
        task_id: The task that is bound to a later version of the dataset.
    """

    version_id: uuid.UUID
    dataset_id: uuid.UUID
    version_no: int
    task_id: uuid.UUID


class ReplacedVersionRepository:
    """Selects and empties replaced versions in the caller's transaction.

    Args:
        db: The worker's session.
    """

    def __init__(self, db: Session) -> None:
        self._db = db

    def lock_dataset(self, version_id: uuid.UUID) -> None:
        """Lock the dataset of a version until the transaction ends; no value changes.

        Opening a successor takes the same lock, so while it is held no new version can start
        to share a file with this one. SQLite takes its write lock here.
        """
        dataset = select(DatasetVersion.dataset_id).where(DatasetVersion.id == version_id)
        self._db.execute(
            update(Dataset)
            .where(Dataset.id == dataset.scalar_subquery())
            .values(created_at=Dataset.created_at)
            .execution_options(synchronize_session=False)
        )

    def replaced(
        self,
        usage: VersionUsage,
        *,
        only: uuid.UUID | None = None,
        after: uuid.UUID | None = None,
        through: uuid.UUID | None = None,
        limit: int = 1,
    ) -> list[ReplacedVersion]:
        """Return versions that meet all four conditions, by their identifier.

        A version is sealed; a later version of its dataset is bound to a task; no cycle of a
        run ever used it; no task is bound to it. Once they hold they always will.

        Args:
            usage: Who uses versions.
            only: Look at this version alone.
            after: Leave out the versions up to and with this identifier.
            through: Leave out the versions after this identifier.
            limit: The most versions to return.
        """
        version, later = DatasetVersion, aliased(DatasetVersion)
        bound, published = usage.bound.subquery(), usage.published.subquery()
        successor = (
            select(bound.c.task_id)
            .join(later, later.id == bound.c.dataset_version_id)
            .where(later.dataset_id == version.dataset_id, later.version_no > version.version_no)
            .order_by(later.version_no.desc())
            .limit(1)
            .correlate(version)
            .scalar_subquery()
        )
        conditions = [
            version.state == "sealed",
            version.id.not_in(select(published.c.dataset_version_id)),
            version.id.not_in(select(bound.c.dataset_version_id)),
        ]
        if only is not None:
            conditions.append(version.id == only)
        if after is not None:
            conditions.append(version.id > after)
        if through is not None:
            conditions.append(version.id <= through)
        unused = (
            select(version.id, version.dataset_id, version.version_no, successor.label("task_id"))
            .where(*conditions)
            .subquery()
        )
        rows = self._db.execute(
            select(unused).where(unused.c.task_id.is_not(None)).order_by(unused.c.id).limit(limit)
        )
        return [ReplacedVersion(*row) for row in rows]

    def items_in_parts(self, version_id: uuid.UUID, size: int) -> list[Select[uuid.UUID]]:
        """Return queries that select the items of a version, by at most ``size`` rows of a file."""
        item, batch = DatasetItem, DatasetImportBatch
        ends = self._db.execute(
            select(batch.id, func.max(item.source_row_no))
            .join(item, item.dataset_import_batch_id == batch.id)
            .where(batch.dataset_version_id == version_id)
            .group_by(batch.id)
        ).all()
        return [
            select(item.id).where(
                item.dataset_import_batch_id == batch_id,
                item.source_row_no >= first,
                item.source_row_no < first + size,
            )
            for batch_id, last in ends
            for first in range(1, last + 1, size)
        ]

    def file_references(
        self, dataset_id: uuid.UUID, version_id: uuid.UUID, *, inside: bool
    ) -> list[FileReference]:
        """Return the objects the batches of one version, or of all the others, refer to."""
        rows = self._db.execute(file_references_of(dataset_id, version_id, inside=inside))
        return [FileReference.from_batch(*row) for row in rows]

    def mark_deleted(self, version_id: uuid.UUID, now: datetime) -> None:
        """Turn a sealed version into one without content; its rows may be deleted after it.

        Raises:
            sqlalchemy.exc.IntegrityError: The database finds that a condition does not hold.
        """
        self._db.execute(
            update(DatasetVersion)
            .where(DatasetVersion.id == version_id, DatasetVersion.state == "sealed")
            .values(
                state="content_deleted",
                content_digest=None,
                digest_salt=None,
                content_deleted_at=now,
            )
            .execution_options(synchronize_session=False)
        )

    def delete_public(self, version_id: uuid.UUID) -> None:
        """Delete the items and the batches; the protected rows are gone already.

        What another module keeps about an item goes with it, through its own foreign key: the
        search texts of a task are the one thing that does.
        """
        for statement in public_deletions(version_id):
            self._db.execute(statement.execution_options(synchronize_session=False))

    def rows_left(self, version_id: uuid.UUID) -> int:
        """Return how many batches and items the version still has."""
        batch = DatasetImportBatch
        batches = select(func.count()).where(batch.dataset_version_id == version_id)
        items = (
            select(func.count(DatasetItem.id))
            .join(batch, batch.id == DatasetItem.dataset_import_batch_id)
            .where(batch.dataset_version_id == version_id)
        )
        return sum(int(self._db.scalar(count) or 0) for count in (batches, items))
