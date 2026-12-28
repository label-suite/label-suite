"""Reading what the conditions of publishing are decided from (system-design §分層與類別).

``PublicationFactsReader`` serves the overview and the publication, so both decide from the
same reads. An annotator counts by the member status in the task alone: one whose platform
account is disabled but who is still active in the task counts, and is assigned work (#1146
ruling). A reviewer counts only when their account can be used too (``ready_reviewers``); whether
the roster lists an arbiter at all looks at the task alone. It only reads; the publication calls
it after it has locked the task.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.dataset_items import DatasetBinding, DatasetItemSource
from app.modules.task.publication_checks import PublicationFacts
from app.modules.task.repository import (
    CurrentCycle,
    ReviewRosterRepository,
    TaskMembershipRepository,
    TaskSettingsRow,
)
from app.modules.task.service.ready_roster import ready_reviewers
from app.modules.task.statuses import as_task_status

__all__ = ["PublicationFactsReader"]


class PublicationFactsReader:
    """Reads the facts of one task; never writes and never commits.

    Args:
        db: The caller's session; only read.
        source: Where the task's dataset is read.
    """

    def __init__(self, db: AsyncSession, source: DatasetItemSource) -> None:
        self._db = db
        self._source = source
        self._members = TaskMembershipRepository(db)
        self._rosters = ReviewRosterRepository(db)

    async def dataset(
        self, task_id: uuid.UUID, cycle: CurrentCycle | None
    ) -> DatasetBinding | None:
        """Return the dataset the current cycle froze, or the one bound now without a cycle."""
        version_id = None if cycle is None else cycle.dataset_version_id
        return await self._source.binding(self._db, task_id, version_id)

    async def read(self, task: TaskSettingsRow, cycle: CurrentCycle | None) -> PublicationFacts:
        """Return the facts of ``task`` in its current ``cycle``.

        Raises:
            Exception: Whatever a read raises, unchanged.
        """
        latest = None if cycle is None else cycle.latest_round
        active = await self._rosters.effective(task.id)
        ready = await ready_reviewers(self._db, active)
        selected = [row for row in ready if row.selected]
        return PublicationFacts(
            status=as_task_status(task.status),
            sampling_value=task.sampling_value,
            min_annotators=task.min_annotators,
            annotator_ids=await self._members.active_ids(task.id, "annotator"),
            reviewers=len(selected),
            arbiters=sum(row.arbiter for row in selected),
            arbiter_listed=any(row.selected and row.arbiter for row in active),
            unselected_reviewers=len(ready) - len(selected),
            dataset=await self.dataset(task.id, cycle),
            used_items=0 if cycle is None else cycle.used_items,
            latest_iaa_status=None if latest is None else latest.iaa_status,
        )
