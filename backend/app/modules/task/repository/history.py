"""Reads and appends annotation history events (repository layer; annotation-history D1, D3).

Only the three ``history_*`` services use this module, and nothing else names the table
(``tests/lint/test_history_access.py``). It is not exported from ``repository/__init__.py``.
The reads here answer everybody the same; who may see what is decided by ``level_for``.

Events are found by their run and slot, the first two columns of the unique key. The task is
never part of the condition: a foreign key makes it the slot's own, and before PostgreSQL has
statistics of a new run it would search all events of the task. Nothing here commits.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, cast

from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.modules.task.history_types import EventContent, EventHeader, HistoryWrite
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskConfigVersion,
    TaskMembership,
    TaskRun,
    TaskRunCycle,
    TaskTrialRound,
)
from app.modules.task.repository.slot_states import join_slot_state, slot_state
from app.modules.task.work_states import HistoryAction, RunType

__all__ = ["HistoryRepository", "UnitRow", "referenced_sessions"]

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

_SOURCE_COLUMNS = tuple(dict.fromkeys(_SOURCE_COLUMN.values()))


@dataclass(frozen=True, slots=True)
class UnitRow:
    """A slot and what decides who may see its history.

    Attributes:
        assignment_id: The slot.
        run_id: Its run.
        item_id: Its item; the slots of one item in one run belong together.
        assignee_membership_id: Who holds it now, or ``None``.
        assignee_user_id: The account of that membership.
        run_type: The stage of the run.
        completed_at: When its dry-run round ended; ``None`` while it runs and for the
            official run.
        submitted: Whether its annotation is submitted. A slot that was excluded afterwards
            still is, so its history does not disappear with it.
        open_work: Whether whoever holds it still has to submit it. An excluded slot is not.
    """

    assignment_id: uuid.UUID
    run_id: uuid.UUID
    item_id: uuid.UUID
    assignee_membership_id: uuid.UUID | None
    assignee_user_id: uuid.UUID | None
    run_type: RunType
    completed_at: datetime | None
    submitted: bool
    open_work: bool


def referenced_sessions(db: Session, session_ids: Sequence[uuid.UUID]) -> set[uuid.UUID]:
    """Return the sign-in sessions among ``session_ids`` that an event names.

    Synchronous, for the daily purge on the worker. It reads no other column of the events.

    Raises:
        sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
    """
    column = AnnotationHistoryEvent.account_session_id
    found = db.scalars(select(column).where(column.in_(session_ids)).distinct())
    return {session_id for session_id in found if session_id is not None}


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

    async def add_events(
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

    async def units_of_items(
        self, task_id: uuid.UUID, assignment_ids: Collection[uuid.UUID]
    ) -> list[UnitRow]:
        """Return the slots asked for with every other slot of their items in the same run.

        One statement, whatever the number of slots. A slot of another task or one that does
        not exist is left out, and so are its neighbours.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot = TaskAnnotationAssignment
        items = (
            select(slot.task_run_id.label("run_id"), slot.dataset_item_id.label("item_id"))
            .where(slot.id.in_(assignment_ids))
            .distinct()
            .subquery()
        )
        statement = (
            select(
                slot.id,
                slot.task_run_id,
                slot.dataset_item_id,
                slot.assignee_membership_id,
                TaskMembership.user_id,
                TaskRun.run_type,
                TaskTrialRound.completed_at,
                AnnotationRecord.status,
                slot_state(),
            )
            .select_from(slot)
            .join(
                items,
                and_(slot.task_run_id == items.c.run_id, slot.dataset_item_id == items.c.item_id),
            )
            .join(TaskRun, and_(TaskRun.id == slot.task_run_id, TaskRun.task_id == task_id))
            .outerjoin(TaskTrialRound, TaskTrialRound.id == TaskRun.trial_round_id)
            .outerjoin(TaskMembership, TaskMembership.id == slot.assignee_membership_id)
        )
        rows = await self._session.execute(join_slot_state(statement))
        return [
            UnitRow(
                assignment_id=slot_id,
                run_id=run_id,
                item_id=item_id,
                assignee_membership_id=member_id,
                assignee_user_id=user_id,
                run_type=cast(RunType, run_type),
                completed_at=completed_at,
                submitted=record == "submitted",
                open_work=state in {"draft", "pending"},
            )
            for (
                slot_id,
                run_id,
                item_id,
                member_id,
                user_id,
                run_type,
                completed_at,
                record,
                state,
            ) in rows
        ]

    async def headers(
        self, units: Units, *, actor_membership_id: uuid.UUID | None = None
    ) -> list[EventHeader]:
        """Return the events of the slots without their content, in no particular order.

        Args:
            units: The slots.
            actor_membership_id: Only what this member did, or ``None`` for everything.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        slot, event = TaskAnnotationAssignment, AnnotationHistoryEvent
        of_slot = and_(event.run_id == slot.task_run_id, event.assignment_id == slot.id)
        if actor_membership_id is not None:
            # A slot has one run. Naming it here would offer the index of the run's slots, which
            # goes through everybody's events.
            of_slot = and_(
                event.assignment_id == slot.id, event.actor_membership_id == actor_membership_id
            )
        # Slot by slot: a list of slots would let PostgreSQL go through the events of the whole
        # run while its statistics are old. The outer joins keep it from starting elsewhere.
        rows = await self._session.execute(
            select(
                event.id,
                event.assignment_id,
                event.event_no,
                event.action,
                event.actor_membership_id,
                TaskMembership.user_id.label("actor_user_id"),
                event.actor_task_role,
                event.started_at,
                event.lead_time_ms,
                event.occurred_at,
            )
            .select_from(slot)
            .outerjoin(event, of_slot)
            .outerjoin(TaskMembership, TaskMembership.id == event.actor_membership_id)
            .where(slot.id.in_(units))
        )
        return [EventHeader(**row._asdict()) for row in rows if row.id is not None]

    async def contents(self, event_ids: Collection[uuid.UUID]) -> dict[uuid.UUID, EventContent]:
        """Return the content of the events, by event. Ask only for what a viewer may see.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        event = AnnotationHistoryEvent
        rows = await self._session.execute(
            select(
                event.id,
                event.output_key,
                event.reason,
                event.result_snapshot,
                func.coalesce(*(getattr(event, name) for name in _SOURCE_COLUMNS)),
            ).where(event.id.in_(event_ids))
        )
        return {
            event_id: EventContent(output_key, reason, snapshot, source_id)
            for event_id, output_key, reason, snapshot, source_id in rows
        }
