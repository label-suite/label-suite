"""Drawing the items of a run and handing them out to annotators (system-design §抽樣與指派).

Pure functions over identifiers: they never see an item's content, an answer, a split or a
test-set mark, so neither the drawn sample nor its order can depend on one (Hard Rule 6). The
order is fixed by the cycle's seed alone, so a stored seed replays a draw, and the order the
dataset came in, which may keep the test data together, does not show in the list.

Names of the algorithm's versions are stored with every publication. A change that draws or
assigns differently needs a new ``SELECTION_ALGORITHM_VERSION``.
"""

import hashlib
import secrets
import uuid
from collections.abc import Collection, Sequence
from typing import NamedTuple

__all__ = [
    "SELECTION_ALGORITHM_VERSION",
    "SelectionShortageError",
    "Slot",
    "assign_trial",
    "digest",
    "draw",
    "new_seed",
    "rotate_official",
]

SELECTION_ALGORITHM_VERSION = "sha256-order/1+balanced-pairs/1"
"""How items are ordered and dry runs assigned; stored with the seed of every draw."""

_WORK = 1 << 40
"""One item of work; more than any number of shared items, so work always decides first."""
_TAKEN = 1 << 80
"""The score of an annotator already chosen; adding shared items never makes it the lowest."""


class SelectionShortageError(Exception):
    """There are fewer items or annotators than asked for; nothing smaller is returned.

    The conditions are checked before a draw, so this is a server fault, not a refusal.
    """


class Slot(NamedTuple):
    """One annotation slot: an item, its slot number from 1, and the annotator's membership."""

    item_id: uuid.UUID
    slot_no: int
    member_id: uuid.UUID


def new_seed() -> str:
    """Return the random seed of a new publication cycle, 32 hexadecimal digits."""
    return secrets.token_hex(16)


def draw(
    item_ids: Collection[uuid.UUID],
    used: Collection[uuid.UUID],
    seed: str,
    count: int | None,
) -> tuple[uuid.UUID, ...]:
    """Return the first ``count`` items not used yet, in the seed's order.

    Args:
        item_ids: Every item of the dataset version, in any order.
        used: The items the cycle has already drawn; a set.
        seed: The cycle's seed.
        count: How many to draw; ``None`` takes everything that is left.

    Raises:
        SelectionShortageError: Fewer than ``count`` items are left, or none at all.
    """
    prefix = seed.encode()
    left = sorted(
        (item for item in item_ids if item not in used),
        key=lambda item: hashlib.sha256(prefix + item.bytes).digest(),
    )
    wanted = len(left) if count is None else count
    if wanted < 1 or len(left) < wanted:
        raise SelectionShortageError("fewer items are left than the publication needs")
    return tuple(left[:wanted])


def assign_trial(
    items: Sequence[uuid.UUID], member_ids: Sequence[uuid.UUID], per_item: int
) -> list[Slot]:
    """Give every item to ``per_item`` different annotators, evenly and in varied company.

    Each slot goes to the annotator with the least work so far; among those, to the one who
    has shared the fewest items with the annotators already chosen for this item; among
    those, to the first in ``member_ids``. Wherever the list is cut, any two annotators'
    work differs by at most one item. Plain rotation would keep the same people together
    whenever ``per_item`` divides the team, and agreement would only ever be measured
    within those fixed groups.

    Args:
        items: The drawn items, in list order.
        member_ids: The active annotators, in member-list order.
        per_item: How many annotators each item gets.

    Raises:
        SelectionShortageError: There are fewer than ``per_item`` annotators, or
            ``per_item`` is below 1.
    """
    team = len(member_ids)
    if not 1 <= per_item <= team:
        raise SelectionShortageError("fewer annotators than each item needs")
    if per_item == team:
        return [
            Slot(item, number, member)
            for item in items
            for number, member in enumerate(member_ids, start=1)
        ]
    work = [0] * team
    shared = [[0] * team for _ in range(team)]
    slots: list[Slot] = []
    for item in items:
        chosen = _choose(work, shared, per_item)
        for number, position in enumerate(chosen, start=1):
            slots.append(Slot(item, number, member_ids[position]))
            work[position] += 1
            for other in chosen:
                shared[position][other] += 1
    return slots


def _choose(work: Sequence[int], shared: Sequence[Sequence[int]], per_item: int) -> list[int]:
    """Return the positions of one item's annotators, in the order they were chosen.

    A score is the work so far times ``_WORK``, plus the items shared with those chosen, so
    the lowest score is the rule of ``assign_trial`` and ``index`` breaks a tie by position.
    """
    chosen: list[int] = []
    scores = [amount * _WORK for amount in work]
    for _ in range(per_item):
        best = scores.index(min(scores))
        chosen.append(best)
        scores = [score + met for score, met in zip(scores, shared[best], strict=True)]
        scores[best] = _TAKEN
    return chosen


def rotate_official(items: Sequence[uuid.UUID], member_ids: Sequence[uuid.UUID]) -> list[Slot]:
    """Give every item to one annotator, in turn and in member-list order.

    Raises:
        SelectionShortageError: There is no annotator.
    """
    if not member_ids:
        raise SelectionShortageError("the official run needs an annotator")
    team = len(member_ids)
    return [Slot(item, 1, member_ids[index % team]) for index, item in enumerate(items)]


def digest(items: Sequence[uuid.UUID]) -> str:
    """Return the hex SHA-256 of the items' identifiers, in list order, one per line."""
    return hashlib.sha256("\n".join(str(item) for item in items).encode()).hexdigest()
