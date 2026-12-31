"""What goes into the annotation history and what comes out of it (api-contract §給後面的單).

Writing takes one ``HistoryWrite``: one person's one action, with one event or more. Reading
gives one of three row types, each with more than the one before, so a field a viewer may not
see does not exist on what he gets, and is never an empty value (annotation-history D2).

``HistoryContentRow.source_id`` and ``actor_no`` are for the code that uses the history. An
endpoint never sends them out, and its response schema does not declare them.
"""

import uuid
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Literal, Self

from app.core.permissions import TaskRole
from app.modules.task.work_states import HistoryAction

__all__ = [
    "MAX_LEAD_TIME_MS",
    "ActingAs",
    "EventContent",
    "EventHeader",
    "HistoryActor",
    "HistoryContentRow",
    "HistoryEntryError",
    "HistoryEntryReason",
    "HistoryItem",
    "HistoryRow",
    "HistoryTimedRow",
    "HistoryWrite",
    "ShownTiming",
    "TimedUnitActivity",
    "TimingState",
    "TotalTime",
    "UnitActivity",
    "WorkTiming",
    "acting_as",
]

MAX_LEAD_TIME_MS = 2_147_483_647
"""The longest time the column holds: a signed 32-bit number of milliseconds."""

type ActingAs = Literal["annotator", "reviewer", "arbiter", "project_leader"]
"""The part a person played in one event; an arbiter is a reviewer who adjudicated."""

type TimingState = Literal["measured", "unknown", "not_recorded"]
"""Whether there is a time: a number, one that could not be measured, or none of its own."""

type HistoryEntryReason = Literal[
    "empty_write",
    "action_role",
    "actor_role",
    "snapshot_required",
    "snapshot_forbidden",
    "snapshot_shape",
    "protected_key",
    "output_key",
    "reason_not_allowed",
    "timing_range",
    "nul_text",
    "unknown_unit",
]
"""Why ``record_history`` refused a write."""


class HistoryEntryError(Exception):
    """A caller of ``record_history`` broke its contract.

    It is a mistake in the program, never a refusal a user can fix: do not catch it and do not
    turn it into a ``4xx``. The message holds the reason, the action and, when it is one of the
    fixed key names, the key; any other key name may be a user's own text and is left out.

    Attributes:
        reason: What was wrong.
        action: The action of the event concerned, or ``None`` when it concerns no single one.
        key: The fixed key name concerned, if any.
    """

    def __init__(
        self, reason: HistoryEntryReason, action: str | None = None, key: str | None = None
    ) -> None:
        self.reason: HistoryEntryReason = reason
        self.action = action
        self.key = key
        super().__init__(" ".join(part for part in (reason, action, key) if part))


@dataclass(frozen=True, slots=True)
class WorkTiming:
    """When the work of an action began and how long the page was visible for it.

    The beginning is always known: every role sends it. Build one with ``measured`` or
    ``unknown``; there is no third way, so a caller cannot leave the beginning out.
    """

    started_at: datetime
    lead_time_ms: int | None

    @classmethod
    def measured(cls, started_at: datetime, lead_time_ms: int) -> Self:
        """Return a time that was measured, in milliseconds."""
        return cls(started_at=started_at, lead_time_ms=lead_time_ms)

    @classmethod
    def unknown(cls, started_at: datetime) -> Self:
        """Return a time that could not be measured, or whose number cannot be believed."""
        return cls(started_at=started_at, lead_time_ms=None)


@dataclass(frozen=True, slots=True)
class HistoryItem:
    """One event of an action.

    Attributes:
        assignment_id: The slot.
        action: One of the eight actions.
        output_key: The output type concerned; ``None`` for ``draft_saved`` and ``submitted``,
            which concern the whole slot, and required for the others.
        reason: The reason given; an empty string when there is none.
        answer_changed: Whether the action changed the answer. ``accepted`` and
            ``bypassed`` must then bring a snapshot. Of the ``adjudicated`` of one write, and of
            its ``exception_resolved``, the last that changed an output type must, and no other
            may.
        snapshot: The complete answer after the action, or ``None``.
        source_id: The record that caused the event; the action decides which kind it is.
    """

    assignment_id: uuid.UUID
    action: HistoryAction
    output_key: str | None
    reason: str
    answer_changed: bool
    snapshot: Mapping[str, Any] | None
    source_id: uuid.UUID | None


@dataclass(frozen=True, slots=True)
class HistoryWrite:
    """One person's one action.

    Attributes:
        task_id: The task.
        actor_membership_id: The membership of the person who really acted.
        actor_task_role: His task role then; it must be the role of that membership.
        account_session_id: The sign-in session of the request; ``None`` when it is not
            certain, never a guess.
        at: When the action completed; the time of the caller's own result.
        timing: How long the work took; stored on the first event only.
        items: The events, at least one, numbered in this order.
        left_out: The output types a project leader left something of out of. Only
            ``exception_resolved`` may name any: its snapshot may lack those answers.
    """

    task_id: uuid.UUID
    actor_membership_id: uuid.UUID
    actor_task_role: TaskRole
    account_session_id: uuid.UUID | None
    at: datetime
    timing: WorkTiming
    items: tuple[HistoryItem, ...]
    left_out: frozenset[str] = frozenset()


@dataclass(frozen=True, slots=True)
class EventHeader:
    """An event without its content, as the level of a viewer is decided from it.

    It never leaves the service layer: it holds identifiers, the order and the times.
    """

    id: uuid.UUID
    assignment_id: uuid.UUID
    event_no: int
    action: HistoryAction
    actor_membership_id: uuid.UUID
    actor_user_id: uuid.UUID
    actor_task_role: str
    started_at: datetime | None
    lead_time_ms: int | None
    occurred_at: datetime


@dataclass(frozen=True, slots=True)
class EventContent:
    """The content of an event, read only for the events a viewer may see it of."""

    output_key: str | None
    reason: str
    snapshot: Mapping[str, Any] | None
    source_id: uuid.UUID | None


@dataclass(frozen=True, slots=True)
class HistoryActor:
    """Who acted: exactly one of the name and the code of a deleted account is set."""

    acting_as: ActingAs
    name: str | None
    deleted_code: str | None


@dataclass(frozen=True, slots=True)
class ShownTiming:
    """The time of one event; ``lead_time_ms`` is set exactly when it was measured."""

    state: TimingState
    lead_time_ms: int | None


@dataclass(frozen=True, slots=True)
class TotalTime:
    """The time of a slot; ``lead_time_ms`` is set exactly when all of it was measured."""

    state: TimingState
    lead_time_ms: int | None


@dataclass(frozen=True, slots=True)
class HistoryRow:
    """That something happened: who, in which part, when and what."""

    id: uuid.UUID
    assignment_id: uuid.UUID
    actor: HistoryActor
    action: HistoryAction
    occurred_at: datetime


@dataclass(frozen=True, slots=True)
class HistoryContentRow(HistoryRow):
    """A row with its content.

    Attributes:
        output_key: The output type concerned, or ``None`` for the whole slot.
        reason: The reason given; empty when there was none.
        snapshot: The answer after the action; ``None`` when the event has none.
        source_id: The record that caused the event. Never send it out.
        actor_no: The number of the actor within this one result, from 1, by account. Never
            send it out, keep it or compare it with another result.
    """

    output_key: str | None
    reason: str
    snapshot: Mapping[str, Any] | None
    source_id: uuid.UUID | None
    actor_no: int


@dataclass(frozen=True, slots=True)
class HistoryTimedRow(HistoryContentRow):
    """A row with its content and its time."""

    timing: ShownTiming


@dataclass(frozen=True, slots=True)
class UnitActivity:
    """The last thing a viewer may know about a slot."""

    last_action: HistoryAction
    last_at: datetime


@dataclass(frozen=True, slots=True)
class TimedUnitActivity(UnitActivity):
    """The same with the slot's total time, for its own reviewer."""

    total: TotalTime


def acting_as(task_role: str, action: HistoryAction) -> ActingAs:
    """Return the part a person of ``task_role`` played when doing ``action``.

    Raises:
        ValueError: ``task_role`` is not a task role; the message does not name it.
    """
    if task_role == "reviewer":
        return "arbiter" if action == "adjudicated" else "reviewer"
    if task_role == "annotator":
        return "annotator"
    if task_role == "project_leader":
        return "project_leader"
    raise ValueError("unknown task role in the annotation history")
