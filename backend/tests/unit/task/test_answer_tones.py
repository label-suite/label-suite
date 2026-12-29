"""How far a score is off the mean (spec 04-01 第 73、74 條, Q56; system-design §著色)."""

import math
from collections.abc import Mapping

import pytest

from app.modules.task.answer_statistics import DimensionStatistics, OutputTally
from app.modules.task.answer_tones import ScoreTone, score_tone


def _value(scores: Mapping[str, float]) -> dict[str, object]:
    return {"scores": [{"dimension": name, "value": value} for name, value in scores.items()]}


def _tones(*scores: float) -> list[ScoreTone | None]:
    """Return the tone of each of these scores of one dimension among them all."""
    tally = OutputTally("scores", dimensions=["x"])
    for score in scores:
        tally.add(_value({"x": score}), bypassed=False)
    dimensions = tally.result().dimensions
    return [score_tone(_value({"x": score}), dimensions) for score in scores]


@pytest.mark.parametrize(
    ("scores", "tones"),
    [
        ((3, 5), ["within", "within"]),
        ((1, 1, 5), ["within", "within", "over_one"]),
        ((1, 5, 5, 5), ["over_one_and_half", "within", "within", "within"]),
        ((4,), ["within"]),
        ((3, 3, 3), ["within"] * 3),
        ((0.1, 0.1, 0.1), ["within"] * 3),
        ((0.1,) * 7, ["within"] * 7),
        ((1e9 + 0.1,) * 3, ["within"] * 3),
    ],
)
def test_the_tone_is_how_many_standard_deviations_it_is_off(
    scores: tuple[float, ...], tones: list[ScoreTone]
) -> None:
    """Scenarios: 維度評分依偏差著色, 標準差為零顯綠, 人少時評分看不到紅色."""
    assert _tones(*scores) == tones


def _dimension(name: str = "x", *, mean: float = 10, std: float = 2) -> DimensionStatistics:
    return DimensionStatistics(name, mean, std, mean - 1.5 * std, mean + 1.5 * std)


@pytest.mark.parametrize(
    ("score", "tone"),
    [
        (12, "within"),
        (8, "within"),
        (12.001, "over_one"),
        (13, "over_one"),
        (7, "over_one"),
        (13.001, "over_one_and_half"),
        (math.nextafter(12, math.inf), "within"),
        (math.nextafter(13, math.inf), "over_one"),
    ],
)
def test_exactly_as_much_is_not_more_and_neither_is_an_error_of_rounding(
    score: float, tone: ScoreTone
) -> None:
    assert score_tone(_value({"x": score}), [_dimension()]) == tone


def test_the_farthest_dimension_decides() -> None:
    dimensions = [_dimension("a"), _dimension("b"), _dimension("c")]

    assert score_tone(_value({"a": 10, "b": 12.5, "c": 10}), dimensions) == "over_one"
    assert score_tone(_value({"a": 14, "b": 12.5, "c": 10}), dimensions) == "over_one_and_half"


def test_nothing_scored_has_no_tone() -> None:
    """Scenario: 只有無法判定的那個標籤不著色: a bypassed answer comes without its value."""
    assert score_tone(None, [_dimension()]) is None
    assert score_tone(_value({}), [_dimension()]) is None
