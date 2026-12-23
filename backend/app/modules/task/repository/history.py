"""Reads and appends annotation history events (repository layer; annotation-history D1, D3).

Only the three ``history_*`` services use this module, and nothing else names the table
(``tests/lint/test_history_access.py``). It is not exported from ``repository/__init__.py``.
The reads here answer everybody the same; who may see what is decided by ``level_for``.

Events are found by their run and slot, the first two columns of the unique key. The task is
never part of the condition: a foreign key makes it the slot's own, and before PostgreSQL has
statistics of a new run it would search all events of the task. Nothing here commits.
"""

import uuid
from collections.abc import Collection, Mapping
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.history_types import HistoryWrite
from app.modules.task.models import (
    AnnotationHistoryEvent,
    TaskAnnotationAssignment,
    TaskConfigVersion,
    TaskMembership,
    TaskRun,
    TaskRunCycle,
)
from app.modules.task.work_states import HistoryAction

__all__ = ["HistoryRepository"]

type Units = Mapping[uuid.UUID, uuid.UUID]
"""Slots, each with the run it belongs to."""

_SOURCE_COLUMN: Mapping[HistoryAction, str] = {
    "draft_saved": "annotation_record_id",
    "submitted": "annotation_record_id",
    "modified": "review_revision_id",
    "accepted": "review_revision_id",
    "bypassed": "review_revision_id",
    "adjudicated": "arbitration_vote_id",
    "exception_resolved": "exception_resolution_id",
    "excluded": "exception_resolution_id",
}
"""Which column holds the record that caused an event; the caller cannot choose it."""


class HistoryRepository:
    """Appends history events and reads them back; never commits.

    Args:
        session: The async session of the current request.
    """

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def lock_units(self, task_id: uuid.UUID, assignment_ids: Collection[uuid.UUID]) -> Units:
        """Lock the slots in ``id`` order and return those of the task with their runs.

        On PostgreSQL this waits for whoever holds one of them. SQLite adds no clause: writers
        queue for the file's write lock instead.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        rows = await self._session.execute(
            select(slot.id, slot.task_id, slot.task_run_id)
            .where(slot.id.in_(assignment_ids))
            .order_by(slot.id)
            .with_for_update()
        )
        return {row.id: row.task_run_id for row in rows if row.task_id == task_id}

    async def member_role(self, task_id: uuid.UUID, membership_id: uuid.UUID) -> str | None:
        """Return the task role of a membership of the task, or ``None`` when it has none such.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        return await self._session.scalar(
            select(TaskMembership.task_role).where(
                TaskMembership.id == membership_id, TaskMembership.task_id == task_id
            )
        )

    async def frozen_configs(self, units: Units) -> dict[uuid.UUID, Mapping[str, Any]]:
        """Return the configuration frozen with each run of ``units``, by run.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        rows = await self._session.execute(
            select(TaskRun.id, TaskConfigVersion.config_payload)
            .join(TaskRunCycle, TaskRunCycle.id == TaskRun.task_run_cycle_id)
            .join(TaskConfigVersion, TaskConfigVersion.id == TaskRunCycle.config_version_id)
            .where(TaskRun.id.in_(set(units.values())))
        )
        return {key: value for key, value in rows}

    async def last_event_nos(self, units: Units) -> dict[uuid.UUID, int]:
        """Return the highest event number of each slot; a slot without events is left out.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        event = AnnotationHistoryEvent
        rows = await self._session.execute(
            select(event.assignment_id, func.max(event.event_no))
            .where(event.run_id.in_(set(units.values())), event.assignment_id.in_(units))
            .group_by(event.assignment_id)
        )
        return {key: value for key, value in rows}

    async def append(
        self, write: HistoryWrite, units: Units, last_nos: Mapping[uuid.UUID, int]
    ) -> tuple[uuid.UUID, ...]:
        """Add the events of an action and flush them; return their identifiers in order.

        Each slot goes on from its number in ``last_nos``. The time of the work goes on the
        first event only, so that it is counted once.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The write failed; it is passed on unchanged.
        """
        numbers = dict(last_nos)
        events: list[AnnotationHistoryEvent] = []
        for position, item in enumerate(write.items):
            slot = item.assignment_id
            numbers[slot] = numbers.get(slot, 0) + 1
            first = position == 0
            event = AnnotationHistoryEvent(
                id=uuid.uuid4(),
                task_id=write.task_id,
                run_id=units[slot],
                assignment_id=slot,
                event_no=numbers[slot],
                actor_membership_id=write.actor_membership_id,
                actor_task_role=write.actor_task_role,
                account_session_id=write.account_session_id,
                action=item.action,
                output_key=item.output_key,
                reason=item.reason,
                result_snapshot=None if item.snapshot is None else dict(item.snapshot),
                started_at=write.timing.started_at if first else None,
                lead_time_ms=write.timing.lead_time_ms if first else None,
                occurred_at=write.at,
            )
            setattr(event, _SOURCE_COLUMN[item.action], item.source_id)
            events.append(event)
        self._session.add_all(events)
        await self._session.flush()
        return tuple(event.id for event in events)
