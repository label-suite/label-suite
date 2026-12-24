"""F1 between pairs of annotators for entries (spec iaa-measures; iaa-computing D1).

Two entries are the same when their merge keys are. The entries of all items two annotators share
are put together before their F1 is computed; the measure is the simple mean of the pairs.
"""

from collections.abc import Collection, Hashable, Mapping
from dataclasses import dataclass
from fractions import Fraction

from app.modules.task.iaa_measures.summary import (
    MAX_CELLS,
    Annotator,
    Cells,
    MeasureResult,
    pairs_of,
    spread,
)

__all__ = ["EntryF1"]


@dataclass(slots=True)
class _Pair:
    same: int = 0
    entries: int = 0


class EntryF1:
    """Adds up the entries of each annotator, item by item.

    Args:
        limit: The most cells; one per pair of annotators.
    """

    def __init__(self, *, limit: int = MAX_CELLS) -> None:
        self._pairs = Cells[tuple[Annotator, Annotator], _Pair](_Pair, limit)

    def add(self, answers: Mapping[Annotator, Collection[Hashable]]) -> None:
        """Add one item.

        Args:
            answers: The merge keys of the entries of each annotator with a valid answer, as a
                set; at least one each. An item of one annotator changes nothing.

        Raises:
            PermanentIaaError: There are more pairs of annotators than ``limit``.
        """
        entries = {person: frozenset(keys) for person, keys in answers.items()}
        for key, left, right in pairs_of(entries):
            pair = self._pairs[key]
            pair.same += len(left & right)
            pair.entries += len(left) + len(right)

    def result(self) -> MeasureResult:
        """Return the measure of everything added."""
        if not self._pairs:
            return MeasureResult(None, "no_shared_items", None)
        values = [Fraction(2 * pair.same, pair.entries) for pair in self._pairs.values()]
        return MeasureResult(sum(values, Fraction(0)) / len(values), None, spread(values))
