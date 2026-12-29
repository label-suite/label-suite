"""How much of one history event one viewer may see (annotation-history D1, D3, D11).

``level_for`` is the only place that decides it. It is a pure function over facts the reader
looked up, so every page that shows the history or anything derived from it agrees. A fact
nobody confirmed counts as not true, and no confirmed fact ever takes something away.

Only ``HistoryReader.viewer`` makes a ``HistoryViewer`` (``tests/lint/test_history_access.py``):
it looks the membership up instead of believing an identifier it was given.
"""

import uuid
from dataclasses import dataclass, field
from enum import IntEnum
from typing import Literal

from app.core.permissions import TaskRole
from app.modules.task.work_states import HistoryAction, RunType

__all__ = [
    "EventFacts",
    "HistoryLevel",
    "HistoryUse",
    "HistoryViewer",
    "ReviewStanding",
    "UnitFacts",
    "level_for",
    "sees_only_own",
]


class HistoryLevel(IntEnum):
    """What a viewer gets of an event; each level contains the ones below it."""

    HIDDEN = 0
    """Nothing: the event is not in the output, not counted and not hinted at."""
    ROW = 1
    """The part, name and time of the actor and the action."""
    CONTENT = 2
    """Also the output type, the reason and the snapshot."""
    TIMED = 3
    """Also the time the work took."""


type HistoryUse = Literal["timeline", "activity", "settled"]
"""What the events are for: the record of a slot, the last action in a list, or the chain of
decisions on the card of a settled unit."""


@dataclass(frozen=True, slots=True)
class HistoryViewer:
    """An effective member of the task in the role he acts in now."""

    task_id: uuid.UUID
    user_id: uuid.UUID
    membership_id: uuid.UUID
    role: TaskRole


@dataclass(frozen=True, slots=True)
class ReviewStanding:
    """What the review side knows about a viewer and a slot; unknown is ``False``.

    Attributes:
        reviews: The slot is assigned to him for review, or he submitted a review of it.
        arbitrates: The slot is in dispute and he may arbitrate it.
        arbitrated: He arbitrated the slot and it is settled.
        rules: He is the project leader and the slot waits for him to handle an exception or
            can be decided by him.
    """

    reviews: bool = False
    arbitrates: bool = False
    arbitrated: bool = False
    rules: bool = False


@dataclass(frozen=True, slots=True)
class UnitFacts:
    """What is known about a slot and the viewer's relation to it.

    Attributes:
        assignee_membership_id: The annotator membership that holds it now, if any.
        run_type: The stage of its run; ``None`` when it is not known.
        revealed: Whether its dry-run round is revealed (``is_round_revealed``).
        submitted: Whether its annotation is submitted.
        own_work_settled: Whether the viewer's account has no unsubmitted slot of his own on
            the same item in the same run. ``False`` when it is not known.
        standing: The viewer's review standing on this slot.
        item_arbitrates: Whether he may arbitrate any slot of the same item in the run.
        item_rules: Whether any slot of the same item in the run is his to rule on.
        settled: Whether the unit of the slot is settled. Only ``settled`` asks for it.
    """

    assignee_membership_id: uuid.UUID | None
    run_type: RunType | None
    revealed: bool
    submitted: bool
    own_work_settled: bool
    standing: ReviewStanding = field(default_factory=ReviewStanding)
    item_arbitrates: bool = False
    item_rules: bool = False
    settled: bool = False


@dataclass(frozen=True, slots=True)
class EventFacts:
    """What is known about an event: the action, and the actor's membership and role."""

    action: HistoryAction
    actor_membership_id: uuid.UUID
    actor_task_role: str


def level_for(
    viewer: HistoryViewer, unit: UnitFacts, event: EventFacts, *, use: HistoryUse
) -> HistoryLevel:
    """Return how much of ``event`` on ``unit`` the viewer may see.

    The rules are those of system-design §級別, from top to bottom, and the first that holds
    wins; when none does the event is hidden. Only the role the viewer acts in counts, never
    another role of the same person.

    Args:
        viewer: The viewer.
        unit: The slot.
        event: The event on it.
        use: What the result is for. In a list an annotator only counts his own actions, and a
            reviewer who still has to submit his own annotation of the item sees that something
            happened and no more; in the record of a slot such a reviewer sees nothing. The card
            of a settled unit is for whoever acts as a reviewer and owes no annotation of it.
    """
    if use == "settled":
        return _for_the_card(viewer, unit, event)
    if viewer.role == "annotator":
        return _for_annotator(viewer, unit, event, use)
    if viewer.role == "reviewer":
        level = _for_reviewer(unit, event)
        if unit.own_work_settled:
            return level
        return min(level, HistoryLevel.ROW) if use == "activity" else HistoryLevel.HIDDEN
    if viewer.role == "project_leader":
        return _for_project_leader(unit, event)
    return HistoryLevel.HIDDEN


def sees_only_own(viewer: HistoryViewer, use: HistoryUse) -> bool:
    """Return whether ``level_for`` hides every event the viewer did not do himself.

    The reader then asks the database for his own events alone: how long that takes must not
    grow with what others did (Hard Rule 6).
    """
    return viewer.role == "annotator" and use == "activity"


def _for_annotator(
    viewer: HistoryViewer, unit: UnitFacts, event: EventFacts, use: HistoryUse
) -> HistoryLevel:
    if unit.assignee_membership_id != viewer.membership_id:
        return HistoryLevel.HIDDEN
    if event.actor_task_role == "annotator":
        own = event.actor_membership_id == viewer.membership_id
        return HistoryLevel.CONTENT if own else HistoryLevel.HIDDEN
    if use == "activity" or event.actor_task_role not in {"reviewer", "project_leader"}:
        return HistoryLevel.HIDDEN
    open_to_annotators = unit.run_type == "official_run" or (
        unit.run_type == "dry_run" and unit.revealed
    )
    return HistoryLevel.ROW if open_to_annotators else HistoryLevel.HIDDEN


def _for_reviewer(unit: UnitFacts, event: EventFacts) -> HistoryLevel:
    if not unit.submitted:
        return HistoryLevel.HIDDEN
    if unit.standing.reviews:
        return HistoryLevel.TIMED
    if event.action == "draft_saved":
        return HistoryLevel.HIDDEN
    if unit.standing.arbitrates or unit.standing.arbitrated:
        return HistoryLevel.TIMED
    if unit.item_arbitrates and event.actor_task_role == "annotator":
        return HistoryLevel.TIMED
    return HistoryLevel.ROW


def _for_the_card(viewer: HistoryViewer, unit: UnitFacts, event: EventFacts) -> HistoryLevel:
    may_open = viewer.role == "reviewer" and unit.own_work_settled
    if may_open and unit.submitted and unit.settled and event.action != "draft_saved":
        return HistoryLevel.CONTENT
    return HistoryLevel.HIDDEN


def _for_project_leader(unit: UnitFacts, event: EventFacts) -> HistoryLevel:
    in_his_hands = unit.standing.rules or unit.item_rules
    if unit.own_work_settled and unit.submitted and in_his_hands and event.action != "draft_saved":
        return HistoryLevel.CONTENT
    return HistoryLevel.HIDDEN
