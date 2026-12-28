"""ICC(2,1) with missing scores (iaa-computing design §單維度、多維度; clarification Q2, P1)."""

import random
from collections.abc import Sequence
from fractions import Fraction

import pytest

from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_measures import DimensionIcc, MeasureResult, icc_of, stored

type Row = Sequence[float | None]

SHROUT_FLEISS: list[Row] = [
    (9, 2, 5, 8),
    (6, 1, 3, 2),
    (8, 4, 6, 8),
    (7, 1, 2, 6),
    (10, 5, 6, 9),
    (6, 2, 4, 7),
]
"""Shrout and Fleiss (1979), table 2: six targets and four judges; ICC(2,1) is published as .29."""


def _measure(rows: Sequence[Row]) -> MeasureResult:
    measure = DimensionIcc(["score"])
    for row in rows:
        measure.add({n: {"score": score} for n, score in enumerate(row) if score is not None})
    return measure.result()


def _value(rows: Sequence[Row]) -> Fraction | None:
    return _measure(rows).value


def test_the_published_example() -> None:
    """Spec 「每個人都標滿時與公開算例相同」."""
    value = _value(SHROUT_FLEISS)

    assert value is not None
    assert stored(value) == 0.289763779528
    assert round(stored(value), 2) == 0.29


@pytest.mark.parametrize(
    ("rows", "expected"),
    [
        ([(1, 2), (3, 3), (5, 4)], Fraction(6, 7)),
        ([(1, 2, None), (3, None, 4), (None, 6, 5)], Fraction(8, 9)),
        ([(1, 5), (3, 3), (5, 1)], Fraction(-3)),
    ],
    ids=["B: complete", "C: with missing scores", "D: the opposite"],
)
def test_the_examples_by_hand(rows: list[Row], expected: Fraction) -> None:
    result = _measure(rows)

    assert (result.value, result.reason) == (expected, None)


def test_exactly_minus_one() -> None:
    """Spec 「剛好是負一」: with floats this would be a little off."""
    assert _value([(0.2, 0.4), (0.5, 0.3), (0.4, 0.2)]) == -1


@pytest.mark.parametrize(
    "rows",
    [[(1, 3), (3, 1)], [(1, 2, None, None), (None, None, 3, 4)]],
    ids=["E: the denominator is zero", "the equations have no one solution"],
)
def test_an_estimate_that_is_not_defined(rows: list[Row]) -> None:
    """Spec 「評分的估計沒有定義」."""
    result = _measure(rows)

    assert (result.value, result.reason, result.std) == (None, "undefined_estimate", None)


def test_one_shared_item_is_too_few() -> None:
    result = _measure([(1, 2), (3, None), (None, 4)])

    assert (result.value, result.reason) == (None, "too_few_shared_items")


def test_equal_scores_everywhere_have_no_variation() -> None:
    result = _measure([(3, 3), (3, 3), (3.0, 3)])

    assert (result.value, result.reason) == (None, "no_variation")


def test_without_a_shared_item_there_is_nothing_to_compare() -> None:
    assert _measure([(1, None), (None, 4)]).reason == "no_shared_items"


def test_an_item_of_one_annotator_changes_nothing() -> None:
    rows: list[Row] = [(1, 2), (3, 3), (5, 4)]

    assert _measure([*rows, (None, 9), (7, None)]) == _measure(rows)


@pytest.mark.parametrize(
    ("components", "expected"),
    [
        ((5, -2, 1), None),
        ((4, 1, -1), Fraction(1)),
        ((1, 1, 2), Fraction(1, 4)),
        ((-2, -2, 4), None),
        ((-3, 1, 1), None),
    ],
    ids=["above one", "exactly one", "between", "zero below", "negative below"],
)
def test_what_the_components_give(
    components: tuple[int, int, int], expected: Fraction | None
) -> None:
    """No answers are known that lead above one; the rule is a guard and tested on its own."""
    assert icc_of(*map(Fraction, components)) == expected


def test_the_mean_leaves_out_the_dimension_without_a_value() -> None:
    """Spec 「巨集平均缺一部分照算」."""
    names = ["CANARY-a", "CANARY-b", "CANARY-c"]
    rows = [((1, 2), (1, 5), (3, 3)), ((3, 3), (3, 3), (3, 3)), ((5, 4), (5, 1), (3, 3))]
    measure = DimensionIcc(names)
    for item in rows:
        measure.add(
            {
                person: {name: scores[person] for name, scores in zip(names, item, strict=True)}
                for person in (0, 1)
            }
        )

    result = measure.result()

    assert [target.target for target in result.targets] == names
    assert [target.value for target in result.targets] == [Fraction(6, 7), -3, None]
    assert result.targets[2].reason == "no_variation"
    assert result.value is not None
    assert stored(result.value) == -1.071428571429
    assert "CANARY" not in repr(result)


def test_whole_and_decimal_scores_mix() -> None:
    """The same scores four times as large give the same value: 0.25 needs more places than 2."""
    rows = [(2, 1.5, 3), (0.25, 1, 2.5), (4, 3.75, 4.5), (1e-07, 0, 1)]
    larger = [tuple(4 * score for score in row) for row in rows]

    assert _value(rows) == _value(larger)


def _by_mean_squares(rows: Sequence[Sequence[int]]) -> Fraction:
    """Return ICC(2,1) of a complete table by the usual formula of Shrout and Fleiss."""
    n, k = len(rows), len(rows[0])
    mean = Fraction(sum(map(sum, rows)), n * k)
    by_row = [Fraction(sum(row), k) for row in rows]
    by_column = [Fraction(sum(column), n) for column in zip(*rows, strict=True)]
    msr = k * sum((each - mean) ** 2 for each in by_row) / (n - 1)
    msc = n * sum((each - mean) ** 2 for each in by_column) / (k - 1)
    total = sum((score - mean) ** 2 for row in rows for score in row)
    mse = (total - msr * (n - 1) - msc * (k - 1)) / ((n - 1) * (k - 1))
    return (msr - mse) / (msr + (k - 1) * mse + Fraction(k, n) * (msc - mse))


def test_a_complete_table_gives_the_usual_formula() -> None:
    draw = random.Random(1419)  # noqa: S311
    for _ in range(50):
        size, people = draw.randrange(3, 8), draw.randrange(2, 6)
        rows = [[draw.randrange(1, 10) for _ in range(people)] for _ in range(size)]
        value = _value(rows)
        if value is not None:
            assert value == _by_mean_squares(rows)


def test_the_spread_is_that_of_the_pairs() -> None:
    """Each pair is a table of its own, of the items both scored."""
    rows: list[Row] = [(1, 2, 4), (3, 3, None), (5, 4, 1), (2, 2, 2)]
    pairs = [
        _value([(row[one], row[other]) for row in rows if None not in (row[one], row[other])])
        for one, other in ((0, 1), (0, 2), (1, 2))
    ]
    known = [value for value in pairs if value is not None]
    assert len(known) == 3
    mean = sum(known) / 3
    variance = sum((value - mean) ** 2 for value in known) / 2

    assert _measure(rows).std == pytest.approx(float(variance) ** 0.5, abs=1e-12)


def test_a_cell_is_a_pair_and_a_dimension() -> None:
    names = ["a", "b"]
    answers = {person: {"a": 1.0, "b": 2.0} for person in range(3)}
    fits, breaks = DimensionIcc(names, limit=6), DimensionIcc(names, limit=5)
    fits.add(answers)
    fits.add(answers)

    with pytest.raises(PermanentIaaError) as caught:
        breaks.add(answers)

    assert caught.value.reason == "too_many_pairs"
