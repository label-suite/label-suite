"""F1 between pairs of annotators for entries (iaa-computing design §實體辨識、關係識別)."""

from collections.abc import Sequence
from fractions import Fraction

import pytest

from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_measures import EntryF1, MeasureResult, stored


def _measure(items: Sequence[Sequence[str | None]]) -> MeasureResult:
    """Add one item per row; every letter of a text is an entry, ``None`` is no answer."""
    measure = EntryF1()
    for item in items:
        measure.add({n: frozenset(each) for n, each in enumerate(item) if each is not None})
    return measure.result()


def test_the_example_by_hand() -> None:
    """Spec 「三位標記員兩兩比對後取平均」: 4/6, 1 and 2/4."""
    result = _measure([("12", "13", "12"), ("4", "4", None)])

    assert result.value is not None
    assert stored(result.value) == 0.722222222222
    assert result.std == 0.254587538609


def test_nothing_in_common_is_zero_and_all_in_common_is_one() -> None:
    assert _measure([("ab", "cd"), ("a", "b")]).value == 0
    assert _measure([("ab", "ba"), ("a", "a")]).value == 1


def test_the_items_of_a_pair_are_put_together_before_the_f1() -> None:
    """Averaging the items would give 0.5."""
    assert _measure([("a", "b"), ("abc", "abc")]).value == Fraction(6, 8)


def test_the_same_entry_of_two_items_is_not_the_same() -> None:
    assert _measure([("a", "b"), ("b", "a")]).value == 0


def test_a_pair_without_a_shared_item_is_left_out() -> None:
    result = _measure([("a", "a", None), (None, "b", "c")])

    assert result.value == Fraction(1, 2)
    assert result.std == 0.707106781187


def test_four_of_five_in_common_are_exactly_the_threshold() -> None:
    """Spec 「剛好等於門檻」."""
    result = _measure([("1234a", "1234b", "1234c")])

    assert result.value is not None
    assert stored(result.value) == 0.8
    assert result.std == 0


def test_without_a_shared_item_there_is_nothing_to_compare() -> None:
    result = _measure([("a", None), (None, "a")])

    assert (result.value, result.reason, result.std) == (None, "no_shared_items", None)


def test_a_pair_is_one_cell_and_one_too_many_ends_it() -> None:
    answers = {person: frozenset("a") for person in range(3)}
    fits, breaks = EntryF1(limit=3), EntryF1(limit=2)
    fits.add(answers)
    fits.add(answers)

    with pytest.raises(PermanentIaaError) as caught:
        breaks.add(answers)

    assert caught.value.reason == "too_many_pairs"
