"""Handing review units out to reviewers (annotation-review-assignment D2; spec 04-02 §審核指派).

Pure functions over identifiers: they never see an answer, a split, an output type or a task, so
none of them can change who reviews what (Hard Rules 5 and 6). The stage decides one thing, whether
work is counted by the unit or by the item, and ``GRANULARITY`` is the only place that says so.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from app.modules.task.work_states import RunType

__all__ = [
    "GRANULARITY",
    "Granularity",
    "Holder",
    "ItemReview",
    "WaitingUnit",
    "distribute",
    "holders_of",
]

Granularity = Literal["unit", "item"]
"""What one piece of review work is."""

GRANULARITY: Mapping[RunType, Granularity] = {"dry_run": "item", "official_run": "unit"}
"""How each stage counts and hands out reviews.

In a dry run several annotators work on one item, and one reviewer should see them all."""


@dataclass(frozen=True, slots=True)
class WaitingUnit:
    """A unit nobody has: its slot and the item it is about."""

    assignment_id: uuid.UUID
    item_id: uuid.UUID


@dataclass(frozen=True, slots=True)
class ItemReview:
    """A unit somebody has, of an item that has others waiting.

    Attributes:
        item_id: The item.
        reviewer: Whose the unit is.
        reviewed_at: When they last sent its review; ``None`` while it is pending.
    """

    item_id: uuid.UUID
    reviewer: uuid.UUID
    reviewed_at: datetime | None


@dataclass(frozen=True, slots=True)
class Holder:
    """Who the rest of an item goes to, and whether the item counts for them already."""

    reviewer: uuid.UUID
    has_it: bool


def holders_of(
    reviews: Iterable[ItemReview], reviewers: Sequence[uuid.UUID]
) -> dict[uuid.UUID, Holder]:
    """Return who each item stays with: whoever has it pending, else whoever reviewed it last.

    Args:
        reviews: The units of the items that somebody has, in list order.
        reviewers: Who can take work; an item never stays with anybody else.
    """
    found: dict[uuid.UUID, Holder] = {}
    last: dict[uuid.UUID, datetime] = {}
    for review in reviews:
        if review.reviewer not in reviewers:
            continue
        held = found.get(review.item_id)
        if review.reviewed_at is None:
            if held is None or not held.has_it:
                found[review.item_id] = Holder(review.reviewer, has_it=True)
        elif held is None or (not held.has_it and review.reviewed_at > last[review.item_id]):
            found[review.item_id] = Holder(review.reviewer, has_it=False)
            last[review.item_id] = review.reviewed_at
    return found


def distribute(
    waiting: Sequence[WaitingUnit],
    reviewers: Sequence[uuid.UUID],
    load: Mapping[uuid.UUID, int],
    holders: Mapping[uuid.UUID, Holder],
    *,
    by: Granularity,
) -> dict[uuid.UUID, uuid.UUID]:
    """Return a reviewer for every waiting unit; nothing when there is nobody.

    One after the other goes to whoever has the least pending at that moment, and on a tie to
    whoever stands first on the roster.

    Args:
        waiting: The units nobody has, in list order.
        reviewers: Who can take work, in roster order.
        load: What each of them has pending, counted by ``by``; nobody missing has any.
        holders: Who an item stays with; only read when counting by the item.
        by: What counts as one piece of work.

    Returns:
        The reviewer by the unit's slot.
    """
    if not reviewers:
        return {}
    pending = {reviewer: load.get(reviewer, 0) for reviewer in reviewers}
    stays = dict(holders) if by == "item" else {}
    given: dict[uuid.UUID, uuid.UUID] = {}
    for unit in waiting:
        holder = stays.get(unit.item_id)
        # ``min`` keeps the first of equals, and ``reviewers`` is in roster order.
        reviewer = holder.reviewer if holder else min(reviewers, key=pending.__getitem__)
        if holder is None or not holder.has_it:
            pending[reviewer] += 1
        if by == "item":
            stays[unit.item_id] = Holder(reviewer, has_it=True)
        given[unit.assignment_id] = reviewer
    return given
