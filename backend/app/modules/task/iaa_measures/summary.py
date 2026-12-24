"""What the five measures of agreement share (iaa-computing D1, D3).

Every measure adds up exact integers and ends in fractions, so that "the denominator is zero" and
"exactly at the threshold" need no tolerance; only what is stored becomes a ``float``. A reason is
a code and never holds a label, a dimension, a value or a person (Hard Rule 6). Nothing here knows
an output type (Hard Rule 5) or reads the database.
"""

from collections.abc import Callable, Hashable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field, replace
from decimal import ROUND_HALF_UP, Decimal, localcontext
from fractions import Fraction
from itertools import combinations
from typing import Literal

from app.modules.task.iaa_calculation import PermanentIaaError

__all__ = [
    "MAX_CELLS",
    "RARE_LABEL",
    "TOO_MANY_PAIRS",
    "Annotator",
    "Budget",
    "Cells",
    "MeasureResult",
    "Reason",
    "TargetResult",
    "macro_average",
    "pairs_of",
    "settle",
    "spread",
    "stored",
]

type Reason = Literal[
    "too_few_annotators",
    "too_few_items",
    "no_shared_items",
    "too_few_shared_items",
    "all_labels_rare",
    "no_variation",
    "undefined_estimate",
    "no_computable_target",
    "rare_label",
]
"""Why there is no value, in the order they are judged; ``rare_label`` is only for a label."""

type Annotator = int
"""An annotator is a number, the same for the whole round; who it is, only the caller knows."""

RARE_LABEL: Reason = "rare_label"

TOO_MANY_PAIRS = "too_many_pairs"
"""The failure code of a round whose pairs of annotators need more than ``MAX_CELLS``."""

MAX_CELLS = 750_000
"""The most counts of pairs one output type may need: one per pair of annotators and target.

They are all that grows in memory, with the square of the number of annotators; so many keep a
worker below 512 MB (design §記憶體的上限).
"""

_PLACE = Decimal(1).scaleb(-12)
_DIGITS = 50
"""Enough that nothing before the twelfth place depends on them."""


class Budget:
    """How many more counts of pairs there may be.

    Args:
        limit: The most there may be.
    """

    def __init__(self, limit: int) -> None:
        self._left = limit

    def take(self) -> None:
        """Take one.

        Raises:
            PermanentIaaError: There is none left; the error holds nothing but its code.
        """
        if self._left <= 0:
            raise PermanentIaaError(TOO_MANY_PAIRS)
        self._left -= 1


class Cells[Key: Hashable, Cell](dict[Key, Cell]):
    """The counts of pairs of annotators; a new one is made when it is first asked for.

    Args:
        make: Makes an empty cell.
        limit: The most cells there may be, or what they share with other counts.
    """

    def __init__(self, make: Callable[[], Cell], limit: int | Budget = MAX_CELLS) -> None:
        super().__init__()
        self._make = make
        self._budget = Budget(limit) if isinstance(limit, int) else limit

    def __missing__(self, key: Key) -> Cell:
        """Add a cell.

        Raises:
            PermanentIaaError: It would be one too many.
        """
        self._budget.take()
        cell = self[key] = self._make()
        return cell


@dataclass(frozen=True, slots=True)
class TargetResult:
    """The result of one label or one dimension.

    Attributes:
        target: The whole path of the label or the name of the dimension.
        value: Its value, or ``None``.
        reason: Why there is none, else ``None``.
        positive_count: How often a label was chosen in the round; ``None`` for a dimension.
        excluded: Whether it is left out of the mean because it is rare.
    """

    target: Hashable = field(repr=False)
    value: Fraction | None = field(repr=False)
    reason: str | None
    positive_count: int | None = None
    excluded: bool = False


@dataclass(frozen=True, slots=True)
class MeasureResult:
    """The result of one measure over a round.

    Attributes:
        value: The value, exact, or ``None``.
        reason: Why there is none, else ``None``.
        std: The spread between the pairs of annotators as it is stored, or ``None``.
        targets: The labels or dimensions, in their order; empty for a measure without any.
    """

    value: Fraction | None = field(repr=False)
    reason: str | None
    std: float | None = field(repr=False)
    targets: tuple[TargetResult, ...] = ()


def _decimal(value: Fraction) -> Decimal:
    return Decimal(value.numerator) / Decimal(value.denominator)


def pairs_of[Answer](
    answers: Mapping[Annotator, Answer],
) -> Iterator[tuple[tuple[Annotator, Annotator], Answer, Answer]]:
    """Yield every two annotators of an item, the lower number first, with their answers."""
    for (one, left), (other, right) in combinations(sorted(answers.items(), key=_number), 2):
        yield (one, other), left, right


def _number(answer: tuple[Annotator, object]) -> Annotator:
    return answer[0]


def stored(value: Fraction | Decimal) -> float:
    """Return a value as it is stored: rounded to the twelfth decimal place, never ``-0.0``."""
    with localcontext(prec=_DIGITS):
        exact = _decimal(value) if isinstance(value, Fraction) else value
        return float(exact.quantize(_PLACE, ROUND_HALF_UP)) + 0.0


def spread(values: Sequence[Fraction | None]) -> float | None:
    """Return the sample standard deviation of the pairs that have a value, as it is stored.

    Returns:
        ``None`` with fewer than two such pairs.
    """
    known = [value for value in values if value is not None]
    if len(known) < 2:
        return None
    mean = sum(known, Fraction(0)) / len(known)
    variance = sum(((value - mean) ** 2 for value in known), Fraction(0)) / (len(known) - 1)
    with localcontext(prec=_DIGITS):
        return stored(_decimal(variance).sqrt())


def _mean(values: Sequence[Fraction | None]) -> Fraction | None:
    known = [value for value in values if value is not None]
    return sum(known, Fraction(0)) / len(known) if known else None


def macro_average(
    targets: Sequence[TargetResult],
    *,
    pairs: Iterable[Sequence[Fraction | None]],
    nothing_left: Reason,
) -> MeasureResult:
    """Return the simple mean of the targets that have a value.

    Args:
        targets: The labels or dimensions.
        pairs: For each pair of annotators its value of each target, in the same order; a pair
            is first averaged over the targets the mean takes. They are gone through once, so
            that not all of them have to be there together.
        nothing_left: The reason when every target is excluded.
    """
    taken = [index for index, target in enumerate(targets) if target.value is not None]
    if taken:
        std = spread([_mean([pair[index] for index in taken]) for pair in pairs])
        value = _mean([targets[index].value for index in taken])
        return MeasureResult(value, None, std, tuple(targets))
    reasons = {target.reason for target in targets if not target.excluded}
    if not reasons:
        reason: str | None = nothing_left
    else:
        reason = reasons.pop() if len(reasons) == 1 else "no_computable_target"
    return MeasureResult(None, reason, None, tuple(targets))


def settle(
    result: MeasureResult, *, annotator_count: int, item_count: int, shared_items: int
) -> MeasureResult:
    """Return the result, or that nothing can be computed because there is too little.

    Too little comes before whatever the formula says, and before a value it may still give.

    Args:
        result: What the formula gave.
        annotator_count: How many annotators have a valid answer.
        item_count: How many items have one.
        shared_items: How many items have the valid answers of two annotators or more.
    """
    if annotator_count < 2:
        reason: Reason = "too_few_annotators"
    elif item_count < 2:
        reason = "too_few_items"
    elif shared_items == 0:
        reason = "no_shared_items"
    else:
        return result
    targets = tuple(
        target if target.excluded else replace(target, value=None, reason=reason)
        for target in result.targets
    )
    return MeasureResult(None, reason, None, targets)
