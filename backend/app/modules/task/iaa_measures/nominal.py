"""Krippendorff's Alpha for one label per item (spec iaa-measures; iaa-computing D1).

Krippendorff, *Computing Krippendorff's Alpha-Reliability* (2011), nominal data with missing
values: an item is a unit, and two labels are the same only when their whole paths are.
"""

from collections import Counter, defaultdict
from collections.abc import Hashable, Mapping
from dataclasses import dataclass, field
from fractions import Fraction

from app.modules.task.iaa_measures.summary import (
    MAX_CELLS,
    Annotator,
    Cells,
    MeasureResult,
    pairs_of,
    spread,
)

__all__ = ["NominalAlpha", "alpha"]


def alpha(values: int, disagreement: Fraction | int, same: int) -> Fraction | None:
    """Return Alpha, or ``None`` when every value is the same.

    Args:
        values: The number of values in items with two or more, ``n``.
        disagreement: Per item the ordered pairs of different values over its values less one.
        same: The sum of the squares of how often each value occurs.
    """
    expected = values * values - same
    return None if expected == 0 else 1 - Fraction(values - 1) * disagreement / expected


def _same(counts: Counter[Hashable]) -> int:
    return sum(count * count for count in counts.values())


@dataclass(slots=True)
class _Pair:
    items: int = 0
    different: int = 0
    counts: Counter[Hashable] = field(default_factory=Counter)

    def alpha(self) -> Fraction | None:
        return alpha(2 * self.items, 2 * self.different, _same(self.counts))


class NominalAlpha:
    """Adds up one label per annotator and item.

    Args:
        limit: The most cells; one per pair of annotators.
    """

    def __init__(self, *, limit: int = MAX_CELLS) -> None:
        self._counts: Counter[Hashable] = Counter()
        self._different: defaultdict[int, int] = defaultdict(int)
        self._pairs = Cells[tuple[Annotator, Annotator], _Pair](_Pair, limit)

    def add(self, answers: Mapping[Annotator, Hashable]) -> None:
        """Add one item.

        Args:
            answers: The label of each annotator with a valid answer. An item of one annotator
                has nothing to compare and changes nothing.

        Raises:
            PermanentIaaError: There are more pairs of annotators than ``limit``.
        """
        if len(answers) < 2:
            return
        own = Counter(answers.values())
        self._counts.update(own)
        self._different[len(answers)] += len(answers) ** 2 - _same(own)
        for key, left, right in pairs_of(answers):
            pair = self._pairs[key]
            pair.items += 1
            pair.different += left != right
            pair.counts[left] += 1
            pair.counts[right] += 1

    def result(self) -> MeasureResult:
        """Return the measure of everything added."""
        if not self._counts:
            return MeasureResult(None, "no_shared_items", None)
        disagreement = sum(
            (Fraction(count, size - 1) for size, count in self._different.items()), Fraction(0)
        )
        value = alpha(self._counts.total(), disagreement, _same(self._counts))
        if value is None:
            return MeasureResult(None, "no_variation", None)
        return MeasureResult(value, None, spread([pair.alpha() for pair in self._pairs.values()]))
