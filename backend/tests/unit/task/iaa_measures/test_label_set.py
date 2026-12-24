"""Alpha label by label for several labels per item (iaa-computing design §多標籤)."""

from fractions import Fraction

import pytest

from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_measures import LabelSetAlpha, MeasureResult, stored

type Path = tuple[str, ...]


def _paths(written: str) -> frozenset[Path]:
    """Read ``xy`` as the two labels x and y."""
    return frozenset((letter,) for letter in written)


def _measure(items: list[tuple[str | None, ...]], options: str = "xyz") -> MeasureResult:
    measure = LabelSetAlpha(_paths(options))
    for item in items:
        measure.add({n: _paths(each) for n, each in enumerate(item) if each is not None})
    return measure.result()


BY_HAND: list[tuple[str | None, ...]] = [
    ("x", "x", "x"),
    ("x", "y", "xy"),
    ("y", "y", "y"),
    ("yz", "y", "x"),
]
"""The design's example: three annotators and four items."""


def test_the_example_by_hand_leaves_the_rare_label_out() -> None:
    """Spec 「稀有標籤被排除並列出清單」."""
    result = _measure(BY_HAND)

    found = {target.target: target for target in result.targets}
    assert [target.target for target in result.targets] == [("x",), ("y",), ("z",)]
    assert found["x",].value is not None
    assert stored(found["x",].value) == 0.388888888889
    assert found["y",].value is not None
    assert stored(found["y",].value) == 0.371428571429
    assert (found["x",].positive_count, found["y",].positive_count) == (6, 7)
    z = found["z",]
    assert (z.value, z.reason, z.positive_count, z.excluded) == (None, "rare_label", 1, True)
    assert result.value is not None
    assert stored(result.value) == 0.380158730159


def test_the_spread_takes_only_the_labels_that_count() -> None:
    """Spec 「多標籤的標準差只用沒被排除的標籤」. By hand, x and y per pair:

    the first two annotators choose x 2 + 1 of 8 times and differ once, y 2 + 3 and differ once;
    with the third they choose x 2 + 3 and 1 + 3 and differ once and twice, y 2 + 2 and 3 + 2
    and differ twice and once.
    """

    def pair(chosen: int, differ: int) -> Fraction:
        return 1 - Fraction(7 * 2 * differ, 2 * chosen * (8 - chosen))

    means = [
        (pair(3, 1) + pair(5, 1)) / 2,
        (pair(5, 1) + pair(4, 2)) / 2,
        (pair(4, 2) + pair(5, 1)) / 2,
    ]
    mean = sum(means) / 3
    variance = sum((each - mean) ** 2 for each in means) / 2

    result = _measure(BY_HAND)

    assert result.std == pytest.approx(float(variance) ** 0.5, abs=1e-12)


def test_a_label_is_its_whole_path() -> None:
    """Spec 「多標籤的逐標籤 Alpha 以整條路徑為標籤」."""
    left, right = ("A", "B"), ("C", "B")
    measure = LabelSetAlpha({("A",), left, ("C",), right})
    for one, other in ((left, left), (left, left), (left, right), (right, right), (right, right)):
        measure.add({0: frozenset([one]), 1: frozenset([other])})

    result = measure.result()

    computed = {target.target: target.value for target in result.targets if not target.excluded}
    assert set(computed) == {left, right}
    assert ("B",) not in {target.target for target in result.targets}
    # Ten values, five for each path, one item in dispute.
    assert computed[left] == computed[right] == result.value == 1 - Fraction(9, 25)


def test_a_child_does_not_count_for_its_parent() -> None:
    """Spec 「稀有標籤的正例次數不併進祖先」."""
    parent, child = ("A",), ("A", "B")
    measure = LabelSetAlpha({parent, child})
    for _ in range(2):
        measure.add({0: frozenset([child]), 1: frozenset([child])})

    result = measure.result()

    assert [(t.target, t.positive_count, t.excluded) for t in result.targets] == [
        (parent, 0, True),
        (child, 4, True),
    ]


def test_five_choices_are_enough_and_those_of_one_annotator_alone_count() -> None:
    four = [("x", "x"), ("x", "y"), ("y", "y"), ("y", "y")]
    fourth: list[tuple[str | None, ...]] = [*four, ("x", None)]
    fifth: list[tuple[str | None, ...]] = [*fourth, ("x", None)]

    before = {t.target: t for t in _measure(fourth, "xy").targets}["x",]
    after = {t.target: t for t in _measure(fifth, "xy").targets}["x",]

    assert (before.positive_count, before.excluded) == (4, True)
    assert (after.positive_count, after.excluded) == (5, False)
    # Only the four shared items are compared: eight values, three of them x, one in dispute.
    assert after.value == 1 - Fraction(7, 15)


def test_only_rare_labels_leave_nothing() -> None:
    """Spec 「巨集平均全缺才無法計算」."""
    result = _measure([("x", "y", "z")] * 3)

    assert (result.value, result.reason, result.std) == (None, "all_labels_rare", None)
    assert [target.positive_count for target in result.targets] == [3, 3, 3]


def test_a_label_everybody_always_chooses_has_no_variation() -> None:
    result = _measure([("x", "x"), ("xy", "xy"), ("xy", "xy"), ("xy", "x")], "xy")

    x, y = result.targets
    assert (x.value, x.reason, x.excluded, x.positive_count) == (None, "no_variation", False, 8)
    assert y.value is not None
    assert result.value == y.value


def test_without_a_shared_item_there_is_nothing_to_compare() -> None:
    result = _measure([("x", None), (None, "x")] * 5, "x")

    assert (result.value, result.reason) == (None, "no_shared_items")


def test_a_cell_is_a_pair_and_a_label_it_used() -> None:
    """The rare ones count as well, because nobody knows yet which are."""
    answers = {0: _paths("ab"), 1: _paths("bc"), 2: _paths("b")}
    # The pairs used a, b, c; a, b; and b, c: seven cells.
    fits, breaks = LabelSetAlpha((), limit=7), LabelSetAlpha((), limit=6)
    fits.add(answers)
    fits.add(answers)

    with pytest.raises(PermanentIaaError) as caught:
        breaks.add(answers)

    assert caught.value.reason == "too_many_pairs"


@pytest.mark.parametrize(("people", "fits"), [(55, True), (56, False)])
def test_the_largest_round_of_500_labels_has_55_annotators(people: int, fits: bool) -> None:
    """Spec 「標記員配對超過上限」 and 「剛好在上限內照常計算」: 742,500 and 770,000 cells."""
    labels = [(f"L{number}",) for number in range(500)]
    everything, most = frozenset(labels), frozenset(labels[1:])
    measure = LabelSetAlpha(labels)
    answers = {person: most if person % 9 else everything for person in range(people)}
    if not fits:
        with pytest.raises(PermanentIaaError):
            measure.add(dict.fromkeys(range(people), everything))
        return
    measure.add(dict.fromkeys(range(people), everything))
    measure.add(answers)

    result = measure.result()

    assert result.value is not None
    assert result.std is not None
