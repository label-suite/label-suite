"""Krippendorff's Alpha for one label per item (iaa-computing design §單一標籤)."""

from fractions import Fraction

import pytest

from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_measures import NominalAlpha, stored

type Row = tuple[str | None, ...]

PUBLISHED = {
    "A": "1 2 3 3 2 1 4 1 2 . . .",
    "B": "1 2 3 3 2 2 4 1 2 5 . 3",
    "C": ". 3 3 3 2 3 4 2 2 5 1 .",
    "D": "1 2 3 3 2 4 4 1 2 5 1 .",
}
"""Krippendorff, *Computing Krippendorff's Alpha-Reliability* (2011), page 9: four observers and
twelve units, a dot for a missing value. The published nominal value is 0.743."""


def _measure(rows: list[Row]) -> NominalAlpha:
    """Add one item per row; ``None`` is no valid answer of that annotator."""
    measure = NominalAlpha()
    for row in rows:
        measure.add({n: (label,) for n, label in enumerate(row) if label is not None})
    return measure


def test_the_example_of_the_specification() -> None:
    """[design A] Three items; the third annotator did not answer the last one."""
    result = _measure([("+", "+", "+"), ("-", "-", "+"), ("-", "-", None)]).result()

    assert result.value == Fraction(9, 16)
    assert result.std == 0.57735026919
    assert result.targets == ()


def test_the_published_example_with_missing_values() -> None:
    """Spec 「有缺值的公開算例」."""
    columns = [line.split() for line in PUBLISHED.values()]
    rows = [
        tuple(None if each == "." else each for each in unit) for unit in zip(*columns, strict=True)
    ]
    assert len(rows) == 12

    result = _measure(rows).result()

    assert result.value is not None
    assert round(stored(result.value), 3) == 0.743
    assert result.value == Fraction(113, 152)


def test_only_the_whole_path_is_the_same_label() -> None:
    measure = NominalAlpha()
    for left, right in ((("A", "B"), ("C", "B")), (("A", "B"), ("A", "B")), (("D",), ("D",))):
        measure.add({0: left, 1: right})

    result = measure.result()

    # Pairs: 1 of 3 differs, n = 6 and the counts are 3, 1 and 2.
    assert result.value == 1 - Fraction(5 * 2, 36 - 14)


def test_the_same_label_everywhere_has_no_variation() -> None:
    result = _measure([("a", "a", "a")] * 3).result()

    assert (result.value, result.reason, result.std) == (None, "no_variation", None)


def test_an_item_of_one_annotator_changes_nothing() -> None:
    rows: list[Row] = [("a", "b"), ("a", "a"), ("b", "b")]

    alone = _measure([*rows, ("c", None), (None, "a")]).result()

    assert alone == _measure(rows).result()


def test_without_a_shared_item_there_is_nothing_to_compare() -> None:
    result = _measure([("a", None), (None, "a")]).result()

    assert (result.value, result.reason) == (None, "no_shared_items")
    assert _measure([]).result().reason == "no_shared_items"


def test_two_annotators_have_no_spread() -> None:
    result = _measure([("a", "b"), ("a", "a"), ("b", "b")]).result()

    assert result.value is not None
    assert result.std is None


def test_a_pair_is_one_cell_and_one_too_many_ends_it() -> None:
    fits, breaks = NominalAlpha(limit=3), NominalAlpha(limit=2)
    answers = {0: ("a",), 1: ("b",), 2: ("a",)}
    fits.add(answers)
    fits.add(answers)

    with pytest.raises(PermanentIaaError) as caught:
        breaks.add(answers)

    assert caught.value.reason == "too_many_pairs"
