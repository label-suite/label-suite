"""What the five measures of agreement have in common (iaa-computing D1, D3).

The rules are those of the design's table of common rules: the simple mean, the spread between
pairs, the reasons in their order, the twelfth decimal place and the limit of cells.
"""

import math
from collections.abc import Sequence
from decimal import Decimal
from fractions import Fraction

import pytest

from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_measures import (
    MAX_CELLS,
    Cells,
    MeasureResult,
    TargetResult,
    macro_average,
    settle,
    spread,
    stored,
)


def _target(
    value: Fraction | None, reason: str | None = None, *, excluded: bool = False
) -> TargetResult:
    return TargetResult("made up", value, reason, excluded=excluded)


# --- std ---


def test_two_pairs_have_a_spread_and_one_has_none() -> None:
    """Spec 「標準差來自兩兩之間的一致性」: by hand, 1 and 0 lie 0.5 from their mean."""
    assert spread([Fraction(1), Fraction(0)]) == 0.707106781187
    assert spread([Fraction(1)]) is None
    assert spread([]) is None


def test_the_spread_divides_by_the_pairs_less_one() -> None:
    """The design's example A: the pairs give 1, 0 and 0."""
    assert spread([Fraction(1), Fraction(0), Fraction(0)]) == 0.57735026919


def test_a_pair_that_cannot_be_computed_is_left_out() -> None:
    assert spread([Fraction(1), None, Fraction(0)]) == 0.707106781187
    assert spread([Fraction(1), None]) is None


def test_equal_pairs_have_a_spread_of_zero() -> None:
    assert spread([Fraction(1, 3)] * 3) == 0


# --- 尾數 ---


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (Fraction(4, 5), 0.8),
        (Fraction(9, 16), 0.5625),
        (Fraction(1, 3), 0.333333333333),
        (Fraction(-2, 3), -0.666666666667),
        (Fraction(-1), -1.0),
        (Fraction(-1, 10**13), 0.0),
        (Fraction(25, 10**13), 3e-12),
    ],
)
def test_a_value_is_stored_to_the_twelfth_place(value: Fraction, expected: float) -> None:
    assert stored(value) == expected


def test_there_is_no_negative_zero() -> None:
    for value in (Decimal("-0.0"), Fraction(-1, 10**20)):
        assert math.copysign(1, stored(value)) == 1


# --- 巨集平均 ---


def test_the_mean_takes_what_can_be_computed() -> None:
    result = macro_average(
        [_target(Fraction(1)), _target(None, "no_variation"), _target(Fraction(0))],
        pairs=[],
        nothing_left="all_labels_rare",
    )

    assert (result.value, result.reason) == (Fraction(1, 2), None)


@pytest.mark.parametrize(
    ("reasons", "expected"),
    [
        (["no_variation", "no_variation"], "no_variation"),
        (["no_variation", "undefined_estimate"], "no_computable_target"),
    ],
)
def test_no_target_left_has_the_one_reason_or_a_common_one(
    reasons: Sequence[str], expected: str
) -> None:
    result = macro_average(
        [_target(None, reason) for reason in reasons], pairs=[], nothing_left="all_labels_rare"
    )

    assert (result.value, result.reason) == (None, expected)


def test_what_is_excluded_does_not_count() -> None:
    rare = _target(None, "rare_label", excluded=True)

    some = macro_average([rare, _target(Fraction(1, 2))], pairs=[], nothing_left="all_labels_rare")
    none = macro_average([rare, rare], pairs=[], nothing_left="all_labels_rare")
    left = macro_average(
        [rare, _target(None, "no_variation")], pairs=[], nothing_left="all_labels_rare"
    )

    assert some.value == Fraction(1, 2)
    assert none.reason == "all_labels_rare"
    assert left.reason == "no_variation"


def test_a_pair_takes_the_mean_of_the_targets_the_measure_took() -> None:
    """The third target has no value for the round, so what a pair has of it does not count."""
    targets = [_target(Fraction(1)), _target(Fraction(0)), _target(None, "no_variation")]
    pairs = [
        [Fraction(1), Fraction(0), Fraction(1)],
        [None, Fraction(1), Fraction(1)],
        [None, None, Fraction(1)],
    ]

    result = macro_average(targets, pairs=pairs, nothing_left="all_labels_rare")

    assert result.std == 0.353553390593


def test_without_a_value_there_is_no_spread() -> None:
    result = macro_average(
        [_target(None, "undefined_estimate")],
        pairs=[[Fraction(1)], [Fraction(0)]],
        nothing_left="all_labels_rare",
    )

    assert result.std is None


# --- 原因的順序 ---


@pytest.mark.parametrize(
    ("counts", "expected"),
    [
        ((1, 1, 0), "too_few_annotators"),
        ((1, 5, 0), "too_few_annotators"),
        ((2, 1, 1), "too_few_items"),
        ((3, 6, 0), "no_shared_items"),
        ((2, 2, 1), "no_variation"),
    ],
)
def test_too_little_comes_before_what_the_formula_says(
    counts: tuple[int, int, int], expected: str
) -> None:
    annotators, items, shared = counts
    found = MeasureResult(
        None,
        "no_variation",
        None,
        (_target(None, "no_variation"), _target(None, "rare_label", excluded=True)),
    )

    result = settle(found, annotator_count=annotators, item_count=items, shared_items=shared)

    assert result.reason == expected
    assert [target.reason for target in result.targets] == [expected, "rare_label"]


def test_a_value_is_taken_back_when_there_is_too_little() -> None:
    found = MeasureResult(Fraction(1, 2), None, 0.5, (_target(Fraction(1, 2)),))

    kept = settle(found, annotator_count=2, item_count=2, shared_items=1)
    result = settle(found, annotator_count=2, item_count=1, shared_items=1)

    assert kept == found
    assert (result.value, result.reason, result.std) == (None, "too_few_items", None)
    assert result.targets[0].value is None


# --- 格數 ---


def test_the_limit_is_750_000_cells() -> None:
    assert MAX_CELLS == 750_000


def test_the_limit_itself_is_fine_and_the_next_cell_is_not() -> None:
    """Spec 「標記員配對太多時立即算失敗」."""
    cells = Cells[str, list[int]](lambda: [0], limit=2)
    cells["CANARY-a"][0] += 1
    cells["CANARY-b"][0] += 1
    cells["CANARY-a"][0] += 1

    with pytest.raises(PermanentIaaError) as caught:
        cells["CANARY-c"][0] += 1

    assert caught.value.reason == "too_many_pairs"
    assert "CANARY" not in repr(caught.value)
    assert caught.value.args == ()
    assert dict(cells) == {"CANARY-a": [2], "CANARY-b": [1]}
