"""Reading the annotation history in tests, and looking for what somebody must not get.

``timeline`` and ``activity`` go through ``HistoryReader`` as an endpoint will: the viewer is
looked up first. ``assert_nothing_of`` searches the whole result as JSON, with its field names,
for every trace an event of ``tests/support/history.py`` can leave: its identifier, its marked
texts, its time and the number it took.
"""

import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.history_types import (
    HistoryContentRow,
    HistoryRow,
    HistoryTimedRow,
    UnitActivity,
    WorkTiming,
)
from app.modules.task.service import REVIEW_STANDINGS, HistoryReader, ReviewStandingSource
from tests.support.history import AT, HistoryScene, Person, add_event, marker, shown

__all__ = [
    "CONTENT_FIELDS",
    "TIME_FIELDS",
    "Told",
    "activity",
    "assert_levels",
    "assert_nothing_of",
    "everybody",
    "fields_of",
    "only",
    "tell",
    "timeline",
]

CONTENT_FIELDS = frozenset({"output_key", "reason", "snapshot", "source_id", "actor_no"})
TIME_FIELDS = frozenset({"timing", "lead_time_ms", "started_at", "total"})


@dataclass(frozen=True)
class Told:
    """A stored event and everything that would give it away.

    Attributes:
        id: The event.
        slot: Its slot.
        actor: Who acted.
        name: What its texts are marked with.
        at: When it completed.
        lead_ms: The time it took, a number no other event has.
    """

    id: uuid.UUID
    slot: uuid.UUID
    actor: Person
    name: str
    at: datetime
    lead_ms: int

    def content(self) -> list[str]:
        """Return the traces of its content and of its time."""
        return [marker(f"reason-{self.name}"), marker(f"answer-{self.name}"), str(self.lead_ms)]

    def traces(self) -> list[str]:
        """Return every trace of it."""
        return [str(self.id), self.at.isoformat(), *self.content()]


async def tell(db: AsyncSession, slot: uuid.UUID, actor: Person, action: str, number: int) -> Told:
    """Append an event whose identifier, texts, time and number are its own.

    ``number`` tells the events of one test apart: a higher one happened later.
    """
    name = f"{action}-{number}"
    at = AT.replace(hour=3, minute=number, second=7)
    lead_ms = 7_000_000 + number * 1_111
    timing = WorkTiming.measured(AT.replace(minute=number), lead_ms)
    event_id = await add_event(db, slot, actor, action, name, at=at, timing=timing)
    return Told(event_id, slot, actor, name, at, lead_ms)


async def timeline(
    db: AsyncSession,
    person: Person,
    slot: uuid.UUID,
    standings: ReviewStandingSource = REVIEW_STANDINGS,
    *,
    task_id: uuid.UUID,
    role: TaskRole | None = None,
) -> tuple[HistoryRow, ...] | None:
    """Read a slot's history as ``person``; ``None`` when he is no viewer at all."""
    reader = HistoryReader(db, standings=standings)
    viewer = await reader.viewer(task_id, person.user_id, role or person.role)
    return None if viewer is None else await reader.timeline(viewer, slot)


async def activity(
    db: AsyncSession,
    person: Person,
    slots: Collection[uuid.UUID],
    standings: ReviewStandingSource = REVIEW_STANDINGS,
    *,
    task_id: uuid.UUID,
) -> Mapping[uuid.UUID, UnitActivity]:
    """Read the last actions of some slots as ``person``, who must be a viewer."""
    reader = HistoryReader(db, standings=standings)
    viewer = await reader.viewer(task_id, person.user_id, person.role)
    assert viewer is not None
    return await reader.activity(viewer, slots)


def only(rows: Sequence[HistoryRow] | None, event: Told) -> HistoryRow:
    """Return the row of ``event``, which must be there once."""
    found = [row for row in rows or () if row.id == event.id]
    assert len(found) == 1
    return found[0]


def fields_of(row: object) -> set[str]:
    """Return the names of the fields ``row`` has."""
    return set(getattr(row, "__dataclass_fields__", {}))


def assert_nothing_of(result: object, *events: Told, content_only: bool = False) -> None:
    """Assert that no trace of the events is anywhere in ``result``.

    Args:
        result: What a reader returned.
        events: The events; those of one test never share a trace.
        content_only: Whether the event itself may be there without its content and time.
    """
    text = shown(result)
    for event in events:
        traces = event.content() if content_only else event.traces()
        assert [trace for trace in traces if trace in text] == []


def assert_levels(
    rows: Sequence[HistoryRow] | None,
    *,
    row: Collection[Told] = (),
    content: Collection[Told] = (),
    timed: Collection[Told] = (),
) -> None:
    """Assert that exactly these events are there, each with exactly its level's fields."""
    wanted: dict[uuid.UUID, type[HistoryRow]] = {event.id: HistoryRow for event in row}
    wanted |= {event.id: HistoryContentRow for event in content}
    wanted |= {event.id: HistoryTimedRow for event in timed}
    assert {found.id: type(found) for found in rows or ()} == wanted
    assert_nothing_of(rows, *row, content_only=True)
    for event in (*content, *timed):
        found = only(rows, event)
        assert isinstance(found, HistoryContentRow)
        whole = event.name.startswith(("draft_saved", "submitted"))
        assert found.reason == ("" if whole else marker(f"reason-{event.name}"))
        has_snapshot = not event.name.startswith(("draft_saved", "excluded"))
        assert (found.snapshot is not None) is has_snapshot
        if has_snapshot:
            assert marker(f"answer-{event.name}") in shown(found.snapshot)


def everybody(scene: HistoryScene) -> tuple[Person, ...]:
    """Return the people of a scene, one per part."""
    return (*scene.annotators, scene.reviewer, scene.arbiter, scene.leader)
