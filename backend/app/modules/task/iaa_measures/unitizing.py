"""The unitizing Alpha, weighted by characters (spec iaa-measures; iaa-computing D1).

Krippendorff, Mathet, Bouvry and Widlöcher (2016), in the form of the authors' erratum. What
nobody marked is a value as well. The paper itself could not be read; the erratum and a published
example, both with one label, agree with this, and two published implementations write several
labels the same way. Putting several texts together is an extension of this project: with the
same annotators everywhere it equals one long text, otherwise there is nothing published.

Everyone with a valid answer covers a text whole, so the margins of the coincidence matrix are the
lengths themselves (the proof is in the design), and only the agreeing lengths need two
annotators at a time. That is a walk along both lists of spans, never a comparison of all with all.
"""

from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from fractions import Fraction

from app.modules.task.iaa_measures.summary import (
    MAX_CELLS,
    Annotator,
    Budget,
    Cells,
    MeasureResult,
    pairs_of,
    spread,
)

__all__ = ["UnitizingAlpha", "unitized_alpha"]

type _Span = tuple[int, int, str]


def unitized_alpha(
    *,
    total: Fraction | int,
    agreeing: Fraction | int,
    squares: Fraction | int,
    by_value: Iterable[Fraction | int],
) -> Fraction | None:
    """Return u-alpha of the five quantities of the coincidence matrix (design ``ℓ``, ``D``, ``S``).

    Args:
        total: The length of the whole matrix.
        agreeing: The length on its diagonal.
        squares: What a unit agrees with itself: the square of the length of each marked one and
            the length of each unmarked stretch.
        by_value: The margin of each label and of "not marked".

    Returns:
        ``None`` when there is only one value.
    """
    expected = total * (total * total - sum(length * length for length in by_value))
    if expected == 0:
        return None
    return 1 - Fraction((total - agreeing) * (total * total - squares)) / expected


@dataclass(frozen=True, slots=True)
class _Own:
    """What one annotator marked in one text."""

    spans: Sequence[_Span]
    by_label: Mapping[str, int]
    marked: int
    squares: int

    @classmethod
    def of(cls, length: int, spans: Sequence[_Span]) -> "_Own":
        by_label: defaultdict[str, int] = defaultdict(int)
        squares = 0
        for start, end, label in spans:
            by_label[label] += end - start
            squares += (end - start) ** 2
        marked = sum(by_label.values())
        return cls(spans, by_label, marked, squares + length - marked)


def _agreeing(length: int, left: _Own, right: _Own) -> int:
    """Return on how many characters of a text two annotators agree."""
    both = same = here = there = 0
    ours, theirs = left.spans, right.spans
    while here < len(ours) and there < len(theirs):
        start, end, label = ours[here]
        other_start, other_end, other_label = theirs[there]
        ends_first = end <= other_end
        shared = (end if ends_first else other_end) - (
            other_start if start < other_start else start
        )
        if shared > 0:
            both += shared
            if label == other_label:
                same += shared
        if ends_first:
            here += 1
        else:
            there += 1
    unmarked = length - left.marked - right.marked + both
    return same + unmarked


@dataclass(slots=True)
class _Sums:
    total: int = 0
    agreeing: int = 0
    squares: int = 0
    by_label: defaultdict[str, int] = field(default_factory=lambda: defaultdict(int))

    def add(self, length: int, own: _Own) -> None:
        self.total += length
        self.squares += own.squares
        for label, marked in own.by_label.items():
            self.by_label[label] += marked

    def alpha(self, agreeing: Fraction | int) -> Fraction | None:
        unmarked = self.total - sum(self.by_label.values())
        return unitized_alpha(
            total=self.total,
            agreeing=agreeing,
            squares=self.squares,
            by_value=[unmarked, *self.by_label.values()],
        )


class UnitizingAlpha:
    """Adds up the spans of each annotator, text by text.

    Args:
        limit: The most cells: for each pair of annotators one for what is not marked and one
            for each label either of them used.
    """

    def __init__(self, *, limit: int = MAX_CELLS) -> None:
        self._sums = _Sums()
        self._agreeing: defaultdict[int, int] = defaultdict(int)
        self._budget = Budget(limit)
        self._pairs = Cells[tuple[Annotator, Annotator], _Sums](_Sums, self._budget)

    def add(self, length: int, answers: Mapping[Annotator, Sequence[_Span]]) -> None:
        """Add one text; an item of a pair has two, and they never overlap.

        Args:
            length: How many characters the text has.
            answers: The spans, ``(start, end, label)``, of each annotator with a valid answer
                to the item, none when that annotator marked nothing in this text. They are in
                order, inside the text, and do not overlap. A text of one annotator changes
                nothing.

        Raises:
            PermanentIaaError: There are more cells than ``limit``.
        """
        if len(answers) < 2:
            return
        own = {person: _Own.of(length, spans) for person, spans in answers.items()}
        for each in own.values():
            self._sums.add(length, each)
        for key, left, right in pairs_of(own):
            agreeing = _agreeing(length, left, right)
            self._agreeing[len(own)] += agreeing
            pair = self._pairs[key]
            pair.agreeing += agreeing
            for each in (left, right):
                for label in each.by_label:
                    if label not in pair.by_label:
                        self._budget.take()
                        pair.by_label[label] = 0
                pair.add(length, each)

    def result(self) -> MeasureResult:
        """Return the measure of everything added."""
        if not self._pairs:
            return MeasureResult(None, "no_shared_items", None)
        # Every pair stands in the matrix twice, once in each order.
        agreeing = sum(
            (Fraction(2 * length, people - 1) for people, length in self._agreeing.items()),
            Fraction(0),
        )
        value = self._sums.alpha(agreeing)
        if value is None:
            return MeasureResult(None, "no_variation", None)
        pairs = [pair.alpha(2 * pair.agreeing) for pair in self._pairs.values()]
        return MeasureResult(value, None, spread(pairs))
