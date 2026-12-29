"""Slots, people and events for the annotation history tests (annotation-history #774).

Nothing in the product writes history yet, so the tests do: ``HistoryScene`` is a task whose
items have several slots, with the people around them, and ``add_event`` stores one event the
way ``record_history`` leaves it, or, for rows from before it, with any pair of times. A slot
that counts as submitted has a submitted record, because its state is read from the record and
not from its events. Every event names the slot, the actor and a marker of its own in its
reason and its snapshot (``CANARY-...``), so a test can look for it in what somebody got.

``GivenStandings`` answers for the review side, which has no tables yet. It is passed to the
reader's constructor; nothing in ``app`` is replaced.

The answers are made up and hold no ground-truth answer (Hard Rule 6).
"""

import dataclasses
import json
import uuid
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.history_types import WorkTiming
from app.modules.task.history_visibility import HistoryViewer, ReviewStanding
from app.modules.task.models import (
    AnnotationHistoryEvent,
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskMembership,
)
from app.modules.task.work_states import RunType
from tests.factories.accounts import add_user
from tests.factories.tasks import DEFAULT_CONFIG, add_membership, add_task
from tests.support.bound_dataset import bind_dataset
from tests.support.review_units import pending_unit
from tests.support.trial_rounds import (
    add_official_run,
    add_trial_round,
    close_current_cycle,
)

__all__ = [
    "AT",
    "CONFIG",
    "GivenStandings",
    "HistoryScene",
    "Person",
    "add_event",
    "add_history_task",
    "add_person",
    "add_scene",
    "add_slot_on",
    "add_two_rounds",
    "answer",
    "marker",
    "membership_status",
    "minutes",
    "shown",
    "submit_slot",
]

AT = datetime(2026, 12, 23, 2, 0, tzinfo=UTC)
"""When the first thing in a history test happened."""

CONFIG: Mapping[str, Any] = DEFAULT_CONFIG | {
    "outputs": ["single_label", "multi_dimension", "entity_recognition"],
    "output_configs": {
        "single_label": {"label_options": [{"name": "positive", "color": "#10B981"}]},
        "multi_dimension": {
            "dimensions": [
                {"name": name, "min": 1, "max": 9, "step": 1} for name in ("valence", "split")
            ]
        },
        "entity_recognition": {"entities": [{"name": "ORG", "color": "#14B8A6"}]},
    },
}
"""Settings with a label, two dimensions (one called ``split``) and entities."""


def minutes(count: float) -> datetime:
    """Return the time ``count`` minutes after ``AT``."""
    return AT + timedelta(minutes=count)


def marker(name: str) -> str:
    """Return a text that only the event called ``name`` holds."""
    return f"CANARY-{name}"


def answer(text: str) -> dict[str, Any]:
    """Return a complete answer to ``CONFIG`` whose texts are ``text``."""
    scores = [{"dimension": "valence", "value": 6.5}, {"dimension": "split", "value": 2}]
    values: dict[str, Any] = {
        "single_label": {"paths": [[text]]},
        "multi_dimension": {"scores": scores},
        "entity_recognition": {"spans": [{"label": "ORG", "text": text, "start": 0, "end": 3}]},
    }
    return {
        "outputs": [
            {"kind": kind, "value": value, "bypassed": False, "bypass_reason": ""}
            for kind, value in values.items()
        ]
    }


@dataclass(frozen=True)
class Person:
    """A member: the account, its name and its membership in one role."""

    user_id: uuid.UUID
    name: str
    membership_id: uuid.UUID
    role: TaskRole


@dataclass(frozen=True)
class HistoryScene:
    """One item of one run with a slot for each of two annotators, and people around it.

    Attributes:
        task_id: The task.
        run_id: The run.
        slots: The slots of ``annotators``, in that order, on the same item.
        annotators: Two annotators.
        reviewer: A reviewer.
        arbiter: Another reviewer.
        leader: The project leader.
    """

    task_id: uuid.UUID
    run_id: uuid.UUID
    slots: tuple[uuid.UUID, uuid.UUID]
    annotators: tuple[Person, Person]
    reviewer: Person
    arbiter: Person
    leader: Person


@dataclass
class GivenStandings:
    """A source of review standings that answers what a test sets, by viewer and slot."""

    by_viewer: dict[uuid.UUID, dict[uuid.UUID, ReviewStanding]] = field(default_factory=dict)
    asked: list[frozenset[uuid.UUID]] = field(default_factory=list)

    def give(self, person: Person, slot: uuid.UUID, **standing: bool) -> "GivenStandings":
        """Let ``person`` have this standing on ``slot``; return self."""
        self.by_viewer.setdefault(person.membership_id, {})[slot] = ReviewStanding(**standing)
        return self

    async def standings(
        self, _db: AsyncSession, viewer: HistoryViewer, assignment_ids: Collection[uuid.UUID]
    ) -> Mapping[uuid.UUID, ReviewStanding]:
        """Return the standings set for the viewer on the slots asked about."""
        self.asked.append(frozenset(assignment_ids))
        given = self.by_viewer.get(viewer.membership_id, {})
        return {slot: given[slot] for slot in assignment_ids if slot in given}

    async def is_settled(
        self, _db: AsyncSession, _viewer: HistoryViewer, _assignment_id: uuid.UUID
    ) -> bool:
        """Nothing is settled: a test that needs it sends a real review."""
        return False


async def add_person(
    db: AsyncSession,
    task_id: uuid.UUID,
    role: TaskRole,
    name: str | None = None,
    *,
    user_id: uuid.UUID | None = None,
) -> Person:
    """Add a member with a name of his own, or give ``user_id`` another role."""
    shown_name = name or marker(f"name-{role}-{uuid.uuid4().hex[:6]}")
    if user_id is None:
        email = f"canary-{uuid.uuid4().hex}@example.com"
        user_id = (await add_user(db, email=email, name=shown_name, plain=None)).id
    member = await add_membership(db, task_id=task_id, user_id=user_id, task_role=role)
    return Person(user_id, shown_name, member.id, role)


async def add_history_task(db: AsyncSession) -> uuid.UUID:
    """Add a task with ``CONFIG`` and nobody in it."""
    creator = await add_user(db, email=f"creator-{uuid.uuid4().hex}@example.com", plain=None)
    task = await add_task(db, created_by=creator.id, config=dict(CONFIG))
    return task.id


async def add_scene(
    db: AsyncSession,
    *,
    run_type: RunType = "dry_run",
    revealed: bool = False,
    task_id: uuid.UUID | None = None,
    people: HistoryScene | None = None,
) -> HistoryScene:
    """Add one item with two slots in a new run of a task.

    Args:
        db: The test session; committed.
        run_type: The stage. An official run follows a round that ended.
        revealed: Whether the dry-run round has ended.
        task_id: The task; a new one when omitted.
        people: A scene of the same task whose people take part again.
    """
    if people is not None:
        task_id = people.task_id
    task_id = task_id or await add_history_task(db)
    if people is None:
        annotators = (
            await add_person(db, task_id, "annotator"),
            await add_person(db, task_id, "annotator"),
        )
        reviewer = await add_person(db, task_id, "reviewer")
        arbiter = await add_person(db, task_id, "reviewer")
        leader = await add_person(db, task_id, "project_leader")
    else:
        annotators, reviewer = people.annotators, people.reviewer
        arbiter, leader = people.arbiter, people.leader
    first, second = annotators
    ended = revealed or run_type == "official_run"
    run = await add_trial_round(db, task_id, ended=ended, holders=[first.membership_id])
    if run_type == "official_run":
        run = await add_official_run(
            db, task_id, round_id=run.round_id, holders=[first.membership_id]
        )
    other = await add_slot_on(db, run.slots[0], second.membership_id)
    return HistoryScene(
        task_id, run.run_id, (run.slots[0], other), annotators, reviewer, arbiter, leader
    )


async def add_two_rounds(db: AsyncSession) -> tuple[HistoryScene, HistoryScene]:
    """Add a revealed round and one of the next cycle, on the same item with the same people.

    An item is in one run of a cycle at most, so it only comes again after the task went back to
    draft, and only when every cycle publishes the task's own dataset.
    """
    task_id = await add_history_task(db)
    await bind_dataset(db, task_id, rows=2)
    first = await add_scene(db, revealed=True, task_id=task_id)
    await close_current_cycle(db, task_id)
    second = await add_scene(db, people=first)
    slots = [await db.get_one(TaskAnnotationAssignment, s.slots[0]) for s in (first, second)]
    assert slots[0].dataset_item_id == slots[1].dataset_item_id
    assert slots[0].task_run_id != slots[1].task_run_id
    return first, second


async def add_slot_on(db: AsyncSession, slot_id: uuid.UUID, holder: uuid.UUID | None) -> uuid.UUID:
    """Add the next slot of the item ``slot_id`` is on, in the same run, and commit."""
    slot = await db.get_one(TaskAnnotationAssignment, slot_id)
    highest = await db.scalar(
        select(func.max(TaskAnnotationAssignment.slot_no)).where(
            TaskAnnotationAssignment.task_run_id == slot.task_run_id,
            TaskAnnotationAssignment.dataset_item_id == slot.dataset_item_id,
        )
    )
    added = TaskAnnotationAssignment(
        id=uuid.uuid4(),
        task_id=slot.task_id,
        task_run_id=slot.task_run_id,
        dataset_item_id=slot.dataset_item_id,
        slot_no=(highest or 0) + 1,
        assignee_membership_id=holder,
        created_at=AT,
        updated_at=AT,
    )
    db.add(added)
    await db.commit()
    return added.id


async def submit_slot(
    db: AsyncSession,
    slot_id: uuid.UUID,
    *,
    status: str = "submitted",
    outputs: Sequence[dict[str, Any]] = (),
) -> None:
    """Store a record of the slot by whoever holds it now, without any event, and commit.

    A submitted one gets its review unit, which nobody has.
    """
    slot = await db.get_one(TaskAnnotationAssignment, slot_id, populate_existing=True)
    db.add(
        AnnotationRecord(
            id=uuid.uuid4(),
            task_id=slot.task_id,
            run_id=slot.task_run_id,
            assignment_id=slot_id,
            author_membership_id=slot.assignee_membership_id,
            answer_payload={"outputs": list(outputs)},
            version=1,
            status=status,
            saved_at=AT,
            submitted_at=AT if status == "submitted" else None,
        )
    )
    if status == "submitted":
        db.add(pending_unit(slot))
    await db.commit()


async def add_event(
    db: AsyncSession,
    slot_id: uuid.UUID,
    actor: Person,
    action: str,
    name: str,
    *,
    at: datetime = AT,
    timing: WorkTiming | None = None,
    lead_only_ms: int | None = None,
    session_id: uuid.UUID | None = None,
) -> uuid.UUID:
    """Append one event as it would be stored and commit; return its identifier.

    Args:
        db: The test session; committed.
        slot_id: The slot.
        actor: Who acted, in his role.
        action: The action. All but a saved draft and an exclusion get a snapshot.
        name: What makes its texts its own (``marker``).
        at: When it completed.
        timing: Its time; ``None`` for an event without one of its own.
        lead_only_ms: A time without a beginning, as only an old event has one.
        session_id: The sign-in session it was done in.
    """
    slot = await db.get_one(TaskAnnotationAssignment, slot_id)
    last = await db.scalar(
        select(func.max(AnnotationHistoryEvent.event_no)).where(
            AnnotationHistoryEvent.assignment_id == slot_id
        )
    )
    whole = action in {"draft_saved", "submitted"}
    event = AnnotationHistoryEvent(
        id=uuid.uuid4(),
        task_id=slot.task_id,
        run_id=slot.task_run_id,
        assignment_id=slot_id,
        event_no=(last or 0) + 1,
        actor_membership_id=actor.membership_id,
        actor_task_role=actor.role,
        account_session_id=session_id,
        action=action,
        output_key=None if whole else "entity_recognition",
        reason="" if whole else marker(f"reason-{name}"),
        result_snapshot=(
            None if action in {"draft_saved", "excluded"} else answer(marker(f"answer-{name}"))
        ),
        started_at=None if timing is None else timing.started_at,
        lead_time_ms=lead_only_ms if timing is None else timing.lead_time_ms,
        occurred_at=at,
    )
    db.add(event)
    await db.commit()
    return event.id


def shown(result: object) -> str:
    """Return what a reader gave as JSON, with every field name, to search for markers in."""

    def plain(value: object) -> object:
        if dataclasses.is_dataclass(value) and not isinstance(value, type):
            return {f.name: plain(getattr(value, f.name)) for f in dataclasses.fields(value)}
        if isinstance(value, Mapping):
            return {str(key): plain(item) for key, item in value.items()}
        if isinstance(value, list | tuple):
            return [plain(item) for item in value]
        return value.isoformat() if isinstance(value, datetime) else value

    return json.dumps(plain(result), default=str, ensure_ascii=False)


async def membership_status(db: AsyncSession, person: Person, status: str) -> None:
    """Set the membership's status directly, as test set-up, and commit."""
    member = await db.get_one(TaskMembership, person.membership_id, populate_existing=True)
    member.membership_status = status
    await db.commit()
