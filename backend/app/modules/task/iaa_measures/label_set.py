"""Alpha label by label for several labels per item (spec iaa-measures; iaa-computing D1).

Every label is a question of its own, answered with "chosen" or "not chosen", and the measure is
the simple mean over the labels. A label is its whole path; a child never counts for its parent. A
label chosen fewer than five times in the round is left out of the mean and still named.
"""

from collections import Counter, defaultdict
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from fractions import Fraction

from app.modules.task.iaa_measures.summary import (
    MAX_CELLS,
    RARE_LABEL,
    Annotator,
    Cells,
    MeasureResult,
    TargetResult,
    macro_average,
    pairs_of,
)

__all__ = ["LabelSetAlpha"]

type _Path = tuple[str, ...]

_LEAST_CHOSEN = 5


def _alpha(answers: int, chosen: int, disagreement: Fraction | int) -> Fraction | None:
    """Return Alpha of one label, or ``None`` when all or none chose it.

    Args:
        answers: The number of answers to shared items, ``n``.
        chosen: How many of them have the label.
        disagreement: Per item those with it times those without, over its answers less one.
    """
    expected = chosen * (answers - chosen)
    return None if expected == 0 else 1 - Fraction(answers - 1) * disagreement / expected


@dataclass(slots=True)
class _Cell:
    chosen: int = 0
    differ: int = 0


class LabelSetAlpha:
    """Adds up the labels each annotator chose, item by item.

    Args:
        options: The paths of every label of the settings, so that one nobody chose is named.
        limit: The most cells; one per pair of annotators and label that either chose.
    """

    def __init__(self, options: Collection[_Path], *, limit: int = MAX_CELLS) -> None:
        self._options = frozenset(options)
        self._answers = 0
        self._chosen: Counter[_Path] = Counter()
        self._all_chosen: Counter[_Path] = Counter()
        self._disputed: defaultdict[tuple[_Path, int], int] = defaultdict(int)
        self._shared: Counter[tuple[Annotator, Annotator]] = Counter()
        self._cells = Cells[tuple[Annotator, Annotator, _Path], _Cell](_Cell, limit)

    def add(self, answers: Mapping[Annotator, frozenset[_Path]]) -> None:
        """Add one item.

        Args:
            answers: The labels each annotator with a valid answer chose. An item of one
                annotator only counts for how often a label was chosen.

        Raises:
            PermanentIaaError: There are more cells than ``limit``.
        """
        chosen = Counter(path for paths in answers.values() for path in paths)
        self._all_chosen.update(chosen)
        size = len(answers)
        if size < 2:
            return
        self._answers += size
        self._chosen.update(chosen)
        for path, count in chosen.items():
            self._disputed[path, size] += count * (size - count)
        for (one, other), left, right in pairs_of(answers):
            self._shared[one, other] += 1
            for path in left | right:
                cell = self._cells[one, other, path]
                in_both = path in left and path in right
                cell.chosen += 2 if in_both else 1
                cell.differ += not in_both

    def result(self) -> MeasureResult:
        """Return the measure of everything added."""
        paths = sorted(self._options | self._all_chosen.keys())
        disagreement: defaultdict[_Path, Fraction] = defaultdict(Fraction)
        for (path, size), count in self._disputed.items():
            disagreement[path] += Fraction(count, size - 1)
        targets = [self._target(path, disagreement[path]) for path in paths]
        pairs = (
            [self._pair_alpha(pair, items, path) for path in paths]
            for pair, items in self._shared.items()
        )
        return macro_average(targets, pairs=pairs, nothing_left="all_labels_rare")

    def _target(self, path: _Path, disagreement: Fraction) -> TargetResult:
        count = self._all_chosen[path]
        if count < _LEAST_CHOSEN:
            return TargetResult(path, None, RARE_LABEL, count, excluded=True)
        if self._answers == 0:
            return TargetResult(path, None, "no_shared_items", count)
        value = _alpha(self._answers, self._chosen[path], disagreement)
        return TargetResult(path, value, "no_variation" if value is None else None, count)

    def _pair_alpha(
        self, pair: tuple[Annotator, Annotator], items: int, path: _Path
    ) -> Fraction | None:
        cell = self._cells.get((*pair, path))
        return None if cell is None else _alpha(2 * items, cell.chosen, cell.differ)
