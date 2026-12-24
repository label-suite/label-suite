"""ICC(2,1) with missing scores, dimension by dimension (spec iaa-measures; iaa-computing D1).

Two-way random effects, absolute agreement, one rater. The components of variance are estimated by
Henderson's first method, which allows missing scores; negative ones are not raised to zero, so
that a complete table gives what Shrout and Fleiss (1979) define. Scores are read as the decimal
numbers they are written as, and every sum is a whole number of units of one decimal place.
"""

from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from fractions import Fraction
from functools import lru_cache

from app.modules.task.iaa_measures.summary import (
    MAX_CELLS,
    Annotator,
    Cells,
    MeasureResult,
    TargetResult,
    macro_average,
    pairs_of,
)

__all__ = ["DimensionIcc", "icc_of"]


def icc_of(items: Fraction, annotators: Fraction, error: Fraction) -> Fraction | None:
    """Return ICC(2,1) of the components of variance.

    Returns:
        ``None`` when they do not add up to more than zero, or when the result is above one. A
        result below minus one is a result: annotators who contradict each other.
    """
    whole = items + annotators + error
    if whole <= 0 or items > whole:
        return None
    return items / whole


@lru_cache(maxsize=4096)
def _exact(score: float) -> tuple[int, int]:
    """Return a score as a whole number and how many decimal places it was moved by."""
    number = Decimal(repr(score))
    places = max(-int(number.as_tuple().exponent), 0)
    return int(number.scaleb(places)), places


@dataclass(slots=True)
class _Pair:
    """The sums of two annotators, in units of ``places`` decimal places."""

    places: int = 0
    items: int = 0
    left: int = 0
    right: int = 0
    squares: int = 0
    products: int = 0

    def add(self, left: int, right: int, places: int) -> None:
        if places > self.places:
            more = 10 ** (places - self.places)
            self.left *= more
            self.right *= more
            self.squares *= more * more
            self.products *= more * more
            self.places = places
        elif places < self.places:
            more = 10 ** (self.places - places)
            left, right = left * more, right * more
        self.items += 1
        self.left += left
        self.right += right
        self.squares += left * left + right * right
        self.products += left * right

    def icc(self) -> Fraction | None:
        items = self.items
        if items < 2:
            return None
        return _estimate(
            _Sums(
                scores=2 * items,
                items=items,
                annotators=2,
                item_sizes=Fraction(2),
                annotator_sizes=Fraction(items),
                squares=Fraction(self.squares),
                by_item=Fraction(self.squares + 2 * self.products, 2),
                by_annotator=Fraction(self.left**2 + self.right**2, items),
                by_all=Fraction((self.left + self.right) ** 2, 2 * items),
            )
        )[0]


@dataclass(frozen=True, slots=True)
class _Sums:
    """What the estimate is made from (design: ``N``, ``a``, ``b``, ``k_a``, ``k_b`` and ``T``)."""

    scores: int
    items: int
    annotators: int
    item_sizes: Fraction
    annotator_sizes: Fraction
    squares: Fraction
    by_item: Fraction
    by_annotator: Fraction
    by_all: Fraction


def _determinant(rows: Sequence[Sequence[Fraction]]) -> Fraction:
    (a, b, c), (d, e, f), (g, h, i) = rows
    return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)


def _estimate(sums: _Sums) -> tuple[Fraction | None, str | None]:
    """Return the ICC, or ``None`` and the reason, from three equations of three components."""
    if sums.squares == sums.by_all:
        return None, "no_variation"
    count, items, annotators = sums.scores, sums.items, sums.annotators
    sizes, loads = sums.item_sizes, sums.annotator_sizes
    rows = [
        [count - sizes, items - loads, Fraction(items - 1)],
        [annotators - sizes, count - loads, Fraction(annotators - 1)],
        [sizes - annotators, loads - items, Fraction(count - items - annotators + 1)],
    ]
    given = [
        sums.by_item - sums.by_all,
        sums.by_annotator - sums.by_all,
        sums.squares - sums.by_item - sums.by_annotator + sums.by_all,
    ]
    whole = _determinant(rows)
    if whole == 0:
        return None, "undefined_estimate"
    components = [
        _determinant(
            [[*row[:at], value, *row[at + 1 :]] for row, value in zip(rows, given, strict=True)]
        )
        / whole
        for at in range(3)
    ]
    value = icc_of(*components)
    return value, "undefined_estimate" if value is None else None


@dataclass(slots=True)
class _Dimension:
    """The sums of one dimension over the shared items, in units of ``places`` decimal places."""

    places: int = 0
    items: int = 0
    total: int = 0
    squares: int = 0
    item_squares: defaultdict[int, int] = field(default_factory=lambda: defaultdict(int))
    sizes: defaultdict[int, int] = field(default_factory=lambda: defaultdict(int))
    counts: defaultdict[Annotator, int] = field(default_factory=lambda: defaultdict(int))
    totals: defaultdict[Annotator, int] = field(default_factory=lambda: defaultdict(int))

    def add(self, scores: Mapping[Annotator, int], places: int) -> None:
        if places > self.places:
            self._refine(10 ** (places - self.places))
            self.places = places
        more = 10 ** (self.places - places)
        size, total = len(scores), 0
        for person, score in scores.items():
            exact = score * more
            total += exact
            self.squares += exact * exact
            self.counts[person] += 1
            self.totals[person] += exact
        self.items += 1
        self.total += total
        self.sizes[size] += 1
        self.item_squares[size] += total * total

    def _refine(self, more: int) -> None:
        self.total *= more
        self.squares *= more * more
        for size in self.item_squares:
            self.item_squares[size] *= more * more
        for person in self.totals:
            self.totals[person] *= more

    def estimate(self) -> tuple[Fraction | None, str | None]:
        if self.items < 2:
            return None, "too_few_shared_items" if self.items else "no_shared_items"
        count = sum(self.counts.values())
        by_item = (Fraction(total, size) for size, total in self.item_squares.items())
        by_annotator = (Fraction(self.totals[one] ** 2, own) for one, own in self.counts.items())
        return _estimate(
            _Sums(
                scores=count,
                items=self.items,
                annotators=len(self.counts),
                item_sizes=Fraction(sum(n * n * many for n, many in self.sizes.items()), count),
                annotator_sizes=Fraction(sum(own * own for own in self.counts.values()), count),
                squares=Fraction(self.squares),
                by_item=sum(by_item, Fraction(0)),
                by_annotator=sum(by_annotator, Fraction(0)),
                by_all=Fraction(self.total**2, count),
            )
        )


class DimensionIcc:
    """Adds up the scores of every dimension, item by item.

    Args:
        dimensions: Their names in the order of the settings; every answer scores all of them.
        limit: The most cells; one per pair of annotators and dimension.
    """

    def __init__(self, dimensions: Sequence[str], *, limit: int = MAX_CELLS) -> None:
        self._dimensions = {name: _Dimension() for name in dimensions}
        self._shared: set[tuple[Annotator, Annotator]] = set()
        self._pairs = Cells[tuple[Annotator, Annotator, str], _Pair](_Pair, limit)

    def add(self, answers: Mapping[Annotator, Mapping[str, float]]) -> None:
        """Add one item.

        Args:
            answers: The score of each dimension by each annotator with a valid answer. An item
                of one annotator has nothing to compare and changes nothing.

        Raises:
            PermanentIaaError: There are more cells than ``limit``.
            KeyError: An answer lacks a dimension; the caller has checked its shape.
        """
        if len(answers) < 2:
            return
        for name, dimension in self._dimensions.items():
            exact = {person: _exact(scores[name]) for person, scores in answers.items()}
            places = max(own for _, own in exact.values())
            aligned = {one: score * 10 ** (places - own) for one, (score, own) in exact.items()}
            dimension.add(aligned, places)
            for (one, other), left, right in pairs_of(aligned):
                self._shared.add((one, other))
                self._pairs[one, other, name].add(left, right, places)

    def result(self) -> MeasureResult:
        """Return the measure of everything added."""
        targets = [
            TargetResult(name, *dimension.estimate())
            for name, dimension in self._dimensions.items()
        ]
        pairs = (
            [self._pairs[one, other, name].icc() for name in self._dimensions]
            for one, other in self._shared
        )
        return macro_average(targets, pairs=pairs, nothing_left="no_shared_items")
