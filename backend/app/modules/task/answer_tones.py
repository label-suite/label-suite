"""How far a score is off the mean, as the reviewer's list colours it (spec 04-01 第 73、74 條).

The colours say how much, not in which direction, so this is not the band of the results page
(spec 03-03), which has its own rule. The specs say not to use one for the other.
"""

import math
from collections.abc import Mapping, Sequence
from typing import Any, Literal

from app.modules.task.answer_statistics import DimensionStatistics

__all__ = ["ScoreTone", "score_tone"]

ScoreTone = Literal["within", "over_one", "over_one_and_half"]
"""By how many standard deviations a score is off the mean, for the farthest dimension."""

_CLOSE = 1e-9
"""Two numbers this near, relatively or absolutely, differ by rounding only."""


def _is_over(distance: float, limit: float) -> bool:
    return distance > limit and not math.isclose(distance, limit, rel_tol=_CLOSE, abs_tol=_CLOSE)


def score_tone(
    value: Mapping[str, Any] | None, dimensions: Sequence[DimensionStatistics]
) -> ScoreTone | None:
    """Return the tone of one answer of scores.

    Args:
        value: The stored value; ``None`` without an answer and when it was bypassed.
        dimensions: The statistics of everybody's answers to the item, this one among them.

    Returns:
        The tone of its farthest dimension, or ``None`` when it has no score.
    """
    given = {} if value is None else {each["dimension"]: each["value"] for each in value["scores"]}
    distances = [
        (abs(given[each.name] - each.mean), each.std) for each in dimensions if each.name in given
    ]
    if not distances:
        return None
    if any(_is_over(distance, 1.5 * std) for distance, std in distances):
        return "over_one_and_half"
    return "over_one" if any(_is_over(distance, std) for distance, std in distances) else "within"
