"""The one way out of the annotation history (service layer; annotation-history D1–D3, D11).

``HistoryReader`` looks up what is true about a viewer and a slot, lets ``level_for`` decide,
and returns only what the level allows. It first reads the events without their content and
then the content of those the viewer may see it of, so the rest never leaves the database.

The facts of the review side come from ``REVIEW_STANDINGS``, which knows whose review a slot is
and who arbitrates or arbitrated it. Exceptions are not handled yet, so of those it knows nothing
and project leaders get the least there is. Whoever adds them does it there; no caller passes facts
of its own (``tests/lint/test_history_access.py``).

The annotation list is going to use this module, so it must not import what the list may not
reach: the run progress, the work of a whole run or the dataset module
(``tests/lint/test_annotation_list_readers.py``).
"""

import uuid
from collections import defaultdict
from collections.abc import Collection, Mapping
from dataclasses import replace
from typing import Any, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.history_activity import latest, shown_timing, total_time
from app.modules.task.history_types import (
    EventContent,
    EventHeader,
    HistoryActor,
    HistoryContentRow,
    HistoryRow,
    HistoryTimedRow,
    TimedUnitActivity,
    UnitActivity,
    acting_as,
)
from app.modules.task.history_visibility import (
    EventFacts,
    HistoryLevel,
    HistoryUse,
    HistoryViewer,
    ReviewStanding,
    UnitFacts,
    level_for,
    sees_only_own,
)
from app.modules.task.repository.history import HistoryRepository, UnitRow
from app.modules.task.repository.memberships import TaskMembershipRepository
from app.modules.task.round_reveal import is_round_revealed
from app.modules.task.service.member_directory import MemberAccount, accounts
from app.modules.task.service.review_facts import RecordedStandings

__all__ = [
    "MAX_ACTIVITY_UNITS",
    "REVIEW_STANDINGS",
    "HistoryReader",
    "ReviewStandingSource",
]

MAX_ACTIVITY_UNITS = 100
"""How many slots ``HistoryReader.activity`` takes at once: the largest page of a list."""


class ReviewStandingSource(Protocol):
    """What the review side knows about a viewer and some slots."""

    async def standings(
        self, db: AsyncSession, viewer: HistoryViewer, assignment_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, ReviewStanding]:
        """Return the viewer's standing on each slot; one left out has none.

        Answer ``False`` for whatever is not certain. Read only, and read all slots at once:
        the number of statements must not grow with them.
        """
        ...

    async def is_settled(
        self, db: AsyncSession, viewer: HistoryViewer, assignment_id: uuid.UUID
    ) -> bool:
        """Return whether the review of a slot is settled, as far as it may be told the viewer.

        ``False`` for anybody who does not act as a reviewer, and whatever is not certain.
        """
        ...


REVIEW_STANDINGS: ReviewStandingSource = RecordedStandings()
"""The source every reader uses."""


class HistoryReader:
    """Reads the annotation history as one viewer may see it; never commits.

    Args:
        db: The async session of the current request.
        standings: The source of review standings. Only tests pass one.
    """

    def __init__(
        self, db: AsyncSession, *, standings: ReviewStandingSource = REVIEW_STANDINGS
    ) -> None:
        self._db = db
        self._standings = standings
        self._events = HistoryRepository(db)

    async def viewer(
        self, task_id: uuid.UUID, user_id: uuid.UUID, acting_role: TaskRole
    ) -> HistoryViewer | None:
        """Return the account as a viewer, or ``None`` without an effective membership.

        Args:
            task_id: The task.
            user_id: The account.
            acting_role: The role it acts in now, from the authorization dependency and never
                from what a request claims.

        Returns:
            ``None`` when the account does not hold the role in the task now, or the task is
            archived; an endpoint answers that like a resource that does not exist.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: The read failed; it is passed on unchanged.
        """
        member = await TaskMembershipRepository(self._db).active_id(task_id, user_id, acting_role)
        return None if member is None else HistoryViewer(task_id, user_id, member, acting_role)

    async def timeline(
        self, viewer: HistoryViewer, assignment_id: uuid.UUID
    ) -> tuple[HistoryRow, ...]:
        """Return what happened to the item of a slot in its run, the newest first.

        An event the viewer may not see is not there, and nothing tells that it is missing.
        At the same time, events are ordered by slot, then the one written last first.

        Args:
            viewer: From ``viewer``.
            assignment_id: The slot. One of another task or that does not exist gives nothing,
                as does one an annotator does not hold now.

        Returns:
            ``HistoryRow``, ``HistoryContentRow`` or ``HistoryTimedRow``, by event.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        units = await self._units(viewer, [assignment_id])
        if assignment_id not in units:
            return ()
        return await self._rows(await self._seen(viewer, units, "timeline"))

    async def settled_chain(
        self, viewer: HistoryViewer, assignment_id: uuid.UUID
    ) -> tuple[HistoryContentRow, ...]:
        """Return what was submitted and decided on a settled unit, the oldest first.

        For the card of the unit alone: neither a reason nor a snapshot may go into a response, not
        even to whoever wrote it (``conflict_chain``).

        Args:
            viewer: From ``viewer``.
            assignment_id: The slot of the unit.

        Returns:
            Nothing while the unit is not settled, for a viewer who does not act as a reviewer and
            for one who still has to submit his own annotation of the item.

        Raises:
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        found = (await self._units(viewer, [assignment_id])).get(assignment_id)
        if found is None:
            return ()
        row, facts = found
        settled = await self._standings.is_settled(self._db, viewer, assignment_id)
        only = {assignment_id: (row, replace(facts, settled=settled))}
        rows = await self._rows(await self._seen(viewer, only, "settled"))
        return tuple(each for each in reversed(rows) if isinstance(each, HistoryContentRow))

    async def _rows(self, seen: list[tuple[EventHeader, HistoryLevel]]) -> tuple[HistoryRow, ...]:
        """Return the rows of these events, the newest first, each with what its level allows."""
        if not seen:
            return ()
        contents = await self._events.contents(
            [event.id for event, level in seen if level >= HistoryLevel.CONTENT]
        )
        people = await accounts(self._db, {event.actor_user_id for event, _ in seen})
        numbers: dict[uuid.UUID, int] = {}
        rows: list[HistoryRow] = []
        for event, level in _newest_first(seen):
            content = contents.get(event.id)
            if content is not None:
                numbers.setdefault(event.actor_user_id, len(numbers) + 1)
            rows.append(_row(event, level, content, people, numbers))
        return tuple(rows)

    async def activity(
        self, viewer: HistoryViewer, assignment_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, UnitActivity]:
        """Return the last thing the viewer may know about each slot of a page.

        The facts are those of ``timeline``, the other slots of the items included; what the
        two uses do differently is in ``level_for``. The number of statements does not grow
        with the slots or their events.

        Args:
            viewer: From ``viewer``.
            assignment_ids: At most ``MAX_ACTIVITY_UNITS`` slots.

        Returns:
            A ``TimedUnitActivity`` for the slot's own reviewer and a ``UnitActivity`` for the
            others. A slot the viewer sees no event of is left out.

        Raises:
            ValueError: Too many slots; a mistake of the caller.
            sqlalchemy.exc.SQLAlchemyError: A read failed; it is passed on unchanged.
        """
        wanted = set(assignment_ids)
        if len(wanted) > MAX_ACTIVITY_UNITS:
            raise ValueError("too many slots for one page of history")
        if not wanted:
            return {}
        every = await self._units(viewer, wanted)
        units = {slot: unit for slot, unit in every.items() if slot in wanted}
        seen: dict[uuid.UUID, list[EventHeader]] = defaultdict(list)
        timed: dict[uuid.UUID, bool] = {
            slot: facts.standing.reviews for slot, (_, facts) in units.items()
        }
        for event, level in await self._seen(viewer, units, "activity"):
            seen[event.assignment_id].append(event)
            timed[event.assignment_id] &= level is HistoryLevel.TIMED
        return {
            slot: _activity(last, events, timed[slot])
            for slot, events in seen.items()
            if (last := latest(events)) is not None
        }

    async def _units(
        self, viewer: HistoryViewer, assignment_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, tuple[UnitRow, UnitFacts]]:
        """Return the slots of the items asked for with the facts about them.

        An annotator only gets the slots he holds now, so the others are not even read.
        """
        rows = await self._events.units_of_items(viewer.task_id, assignment_ids)
        if not rows:
            return {}
        standings = await self._standings.standings(
            self._db, viewer, [row.assignment_id for row in rows]
        )
        return {
            row.assignment_id: (row, facts)
            for row, facts in _facts(viewer, rows, standings)
            if viewer.role != "annotator" or row.assignee_membership_id == viewer.membership_id
        }

    async def _seen(
        self,
        viewer: HistoryViewer,
        units: Mapping[uuid.UUID, tuple[UnitRow, UnitFacts]],
        use: HistoryUse,
    ) -> list[tuple[EventHeader, HistoryLevel]]:
        """Return the events of the slots the viewer may see at all, each with its level."""
        if not units:
            return []
        events = await self._events.headers(
            {slot: row.run_id for slot, (row, _) in units.items()},
            actor_membership_id=viewer.membership_id if sees_only_own(viewer, use) else None,
        )
        levels = (
            (
                event,
                level_for(
                    viewer,
                    units[event.assignment_id][1],
                    EventFacts(event.action, event.actor_membership_id, event.actor_task_role),
                    use=use,
                ),
            )
            for event in events
        )
        return [(event, level) for event, level in levels if level is not HistoryLevel.HIDDEN]


def _facts(
    viewer: HistoryViewer, rows: list[UnitRow], standings: Mapping[uuid.UUID, ReviewStanding]
) -> list[tuple[UnitRow, UnitFacts]]:
    """Return every slot with its facts; some depend on the other slots of the item."""
    items: dict[tuple[uuid.UUID, uuid.UUID], list[UnitRow]] = defaultdict(list)
    for row in rows:
        items[row.run_id, row.item_id].append(row)
    found: list[tuple[UnitRow, UnitFacts]] = []
    for slots in items.values():
        given = [standings.get(row.assignment_id, ReviewStanding()) for row in slots]
        settled = not any(row.open_work and row.assignee_user_id == viewer.user_id for row in slots)
        for row, standing in zip(slots, given, strict=True):
            facts = UnitFacts(
                assignee_membership_id=row.assignee_membership_id,
                run_type=row.run_type,
                revealed=is_round_revealed(row.run_type, row.completed_at),
                submitted=row.submitted,
                own_work_settled=settled,
                standing=standing,
                item_arbitrates=any(other.arbitrates for other in given),
                item_rules=any(other.rules for other in given),
            )
            found.append((row, facts))
    return found


def _newest_first(
    seen: list[tuple[EventHeader, HistoryLevel]],
) -> list[tuple[EventHeader, HistoryLevel]]:
    """Order the events so that every read gives the same order."""
    settled = sorted(seen, key=lambda pair: (pair[0].assignment_id, -pair[0].event_no, pair[0].id))
    return sorted(settled, key=lambda pair: pair[0].occurred_at, reverse=True)


def _row(
    event: EventHeader,
    level: HistoryLevel,
    content: EventContent | None,
    people: Mapping[uuid.UUID, MemberAccount],
    numbers: Mapping[uuid.UUID, int],
) -> HistoryRow:
    """Build the row type of the level; what it does not allow has no field to go to."""
    person = people[event.actor_user_id]
    actor = HistoryActor(
        acting_as=acting_as(event.actor_task_role, event.action),
        name=person.name,
        deleted_code=person.deleted_code,
    )
    values: dict[str, Any] = {
        "id": event.id,
        "assignment_id": event.assignment_id,
        "actor": actor,
        "action": event.action,
        "occurred_at": event.occurred_at,
    }
    if content is None:
        return HistoryRow(**values)
    values |= {
        "output_key": content.output_key,
        "reason": content.reason,
        "snapshot": content.snapshot,
        "source_id": content.source_id,
        "actor_no": numbers[event.actor_user_id],
    }
    if level is not HistoryLevel.TIMED:
        return HistoryContentRow(**values)
    return HistoryTimedRow(**values, timing=shown_timing(event.started_at, event.lead_time_ms))


def _activity(last: EventHeader, events: list[EventHeader], timed: bool) -> UnitActivity:
    if timed:
        return TimedUnitActivity(last.action, last.occurred_at, total_time(events))
    return UnitActivity(last.action, last.occurred_at)
