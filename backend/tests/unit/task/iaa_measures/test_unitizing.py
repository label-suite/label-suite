"""The unitizing Alpha, weighted by characters (iaa-computing design §序列標註; clarification Q3).

Krippendorff, Mathet, Bouvry and Widlöcher (2016) with the authors' erratum. The accumulator is
checked with examples by hand and with a program that builds the whole coincidence matrix character
by character. The published implementation ``zeljkobekcic/KrippendorffUnitizedAlpha`` prints an
example in its README; only the last step is checked with it, see below. The example of
``lindanna/unitized_alpha`` (0.474) is not used: the data it prints is not the data of its result,
whose annotations cover 38.33% of the text while the printed ones cover 13.3%.
"""

import random
import tracemalloc
from collections import defaultdict
from collections.abc import Mapping, Sequence
from fractions import Fraction

import pytest

from app.modules.task.iaa_calculation import PermanentIaaError
from app.modules.task.iaa_measures import UnitizingAlpha, stored, unitized_alpha

type Span = tuple[int, int, str]
type Text = tuple[int, Mapping[int, Sequence[Span]]]
"""How long a text is and what each annotator marked in it."""


def _measure(texts: Sequence[Text]) -> UnitizingAlpha:
    measure = UnitizingAlpha()
    for length, answers in texts:
        measure.add(length, answers)
    return measure


def _value(texts: Sequence[Text]) -> float:
    value = _measure(texts).result().value
    assert value is not None
    return stored(value)


PARTLY: Text = (10, {0: [(0, 4, "P")], 1: [(2, 4, "P")]})
SAME: Text = (10, {person: [(0, 4, "P")] for person in range(3)})


def test_a_partial_overlap_by_hand() -> None:
    """Spec 「部分重疊的手算算例」."""
    assert _value([PARTLY]) == 0.564285714286


def test_texts_with_other_numbers_of_annotators_are_put_together() -> None:
    """Spec 「各筆人數不同時合起來算」; an extension of this project, not of the paper."""
    assert _value([PARTLY, SAME]) == 0.833333333333


def test_three_annotators_by_hand() -> None:
    """Spec 「三位標記員的手算算例」."""
    marked = {
        0: [(3, 14, "k"), (22, 52, "k")],
        1: [(3, 9, "k"), (22, 52, "k")],
        2: [(22, 45, "k")],
    }

    assert _value([(55, marked)]) == 0.585890909091


def test_the_two_texts_of_a_pair_never_overlap() -> None:
    """The design's example of 05-02-S198, once and for two items."""
    first: Text = (10, {0: [(0, 4, "P")], 1: []})
    second: Text = (10, {0: [], 1: [(0, 4, "P")]})

    assert _value([first, second]) == -0.2
    assert _value([first, second, first, second]) == -0.225


def test_the_last_step_gives_the_published_value() -> None:
    """Spec 「公開實作的算例」, from the README of ``zeljkobekcic/KrippendorffUnitizedAlpha``.

    It has one label. These are the margins of its matrix, not its segments: those leave a
    character between each other, and the accumulator takes texts that are covered whole.
    """
    without, labelled = Fraction(103, 2), Fraction(197, 2)

    value = unitized_alpha(
        total=without + labelled, agreeing=117, squares=2541, by_value=[without, labelled]
    )

    assert value is not None
    assert abs(float(value) - 0.5671992508994135) < 1e-12


def test_one_value_everywhere_has_no_variation() -> None:
    unmarked: Text = (10, {0: [], 1: []})
    whole: Text = (10, {0: [(0, 10, "P")], 1: [(0, 10, "P")]})

    for texts in ([unmarked], [whole], [(0, {0: [], 1: []})]):
        result = _measure(texts).result()
        assert (result.value, result.reason, result.std) == (None, "no_variation", None)


def test_a_text_of_one_annotator_changes_nothing() -> None:
    alone: Text = (500, {0: [(3, 400, "P")]})

    assert _measure([PARTLY, alone]).result() == _measure([PARTLY]).result()
    assert _measure([alone]).result().reason == "no_shared_items"


def test_neighbouring_spans_of_one_label_stay_two() -> None:
    """Where one ends and the next begins they agree on every character and not on the units."""
    apart = _value([(10, {0: [(0, 2, "P"), (2, 4, "P")], 1: [(0, 4, "P")]})])

    # Twenty characters, all agreeing; the squares are 4 + 4 + 6 and 16 + 6.
    assert apart == 1
    two = _measure([(10, {0: [(0, 2, "P"), (2, 4, "P")], 1: [(2, 4, "P")]})]).result()
    one = _measure([(10, {0: [(0, 4, "P")], 1: [(2, 4, "P")]})]).result()
    assert two.value == 1 - Fraction(4 * (400 - 26), 20 * (400 - 36 - 196))
    assert one.value == 1 - Fraction(4 * (400 - 34), 20 * (400 - 36 - 196))


# --- 對照程式 ---


def _matrix(texts: Sequence[Text]) -> Fraction | None:
    """Return u-alpha from the coincidence matrix, built from every character of every text."""
    cells: defaultdict[tuple[str, str], Fraction] = defaultdict(Fraction)
    squares = 0
    for length, answers in texts:
        people = len(answers)
        if people < 2:
            continue
        lines = {person: [""] * length for person in answers}
        for person, spans in answers.items():
            for start, end, label in spans:
                lines[person][start:end] = [label] * (end - start)
                squares += (end - start) ** 2
            squares += lines[person].count("")
        for one in answers:
            for other in answers:
                if one != other:
                    for left, right in zip(lines[one], lines[other], strict=True):
                        cells[left, right] += Fraction(1, people - 1)
    margins: defaultdict[str, Fraction] = defaultdict(Fraction)
    for (left, _), length_ in cells.items():
        margins[left] += length_
    total = sum(margins.values(), Fraction(0))
    agreeing = sum((cells[value, value] for value in margins), Fraction(0))
    expected = total * (total**2 - sum(each**2 for each in margins.values()))
    return None if expected == 0 else 1 - (total - agreeing) * (total**2 - squares) / expected


def _spans(draw: random.Random, length: int) -> list[Span]:
    spans, at = [], 0
    while (start := at + draw.randrange(4)) < length:
        at = min(start + 1 + draw.randrange(6), length)
        spans.append((start, at, draw.choice("PQR")))
        if draw.random() < 0.3:
            break
    return spans


def _texts(draw: random.Random, people: Sequence[int]) -> list[Text]:
    """Return some texts; ``people`` gives the numbers of annotators to choose from."""
    return [
        (length, {who: _spans(draw, length) for who in draw.sample(range(5), draw.choice(people))})
        for length in (draw.randrange(1, 40) for _ in range(draw.randrange(1, 6)))
    ]


def test_random_texts_give_what_the_whole_matrix_gives() -> None:
    """With texts some or all but one annotator skipped, and with every pair for itself."""
    draw = random.Random(1419)  # noqa: S311
    for _ in range(300):
        texts = _texts(draw, (1, 2, 3, 5))
        result = _measure(texts).result()

        assert result.value == _matrix(texts)
        pairs = [
            _matrix(
                [
                    (length, {one: answers[one], other: answers[other]})
                    for length, answers in texts
                    if one in answers and other in answers
                ]
            )
            for one in range(5)
            for other in range(one)
        ]
        known = [value for value in pairs if value is not None]
        if result.value is None or len(known) < 2:
            assert result.std is None
        else:
            mean = sum(known) / len(known)
            variance = sum((value - mean) ** 2 for value in known) / (len(known) - 1)
            assert result.std == pytest.approx(float(variance) ** 0.5, abs=1e-11)


def test_with_the_same_people_it_is_one_long_text() -> None:
    draw = random.Random(2016)  # noqa: S311
    for _ in range(100):
        texts = [
            (length, {who: _spans(draw, length) for who in range(3)})
            for length in (draw.randrange(1, 40) for _ in range(4))
        ]
        joined: dict[int, list[Span]] = {who: [] for who in range(3)}
        before = 0
        for length, answers in texts:
            for who, spans in answers.items():
                joined[who] += [(before + s, before + e, label) for s, e, label in spans]
            before += length

        assert _measure(texts).result() == _measure([(before, joined)]).result()


def test_what_nobody_marked_may_be_put_together() -> None:
    """The turns of a dialogue without a mark are added as one text."""
    draw = random.Random(1318)  # noqa: S311
    for _ in range(100):
        who = range(3)
        texts = [
            (length, dict(zip(who, answers.values(), strict=True)))
            for length, answers in _texts(draw, (3,))
        ]
        bare = [draw.randrange(50) for _ in range(4)]
        apart: list[Text] = [(length, dict.fromkeys(who, ())) for length in bare]

        together: Text = (sum(bare), dict.fromkeys(who, ()))
        assert _measure([*texts, *apart]).result() == _measure([*texts, together]).result()


class _Counted(int):
    """A position that counts how often it is compared with another."""

    seen = 0

    def __le__(self, other: int) -> bool:
        _Counted.seen += 1
        return int(self) <= int(other)

    def __lt__(self, other: int) -> bool:
        _Counted.seen += 1
        return int(self) < int(other)


def test_twice_the_spans_take_twice_the_steps() -> None:
    steps = []
    for count in (200, 400):
        spans = [(_Counted(3 * n), _Counted(3 * n + 2), "P") for n in range(count)]
        _Counted.seen = 0
        _measure([(3 * count, {0: spans, 1: spans})])
        steps.append(_Counted.seen)

    assert 0 < steps[1] <= 2.2 * steps[0]


def test_a_pair_and_each_of_its_labels_is_a_cell_and_one_too_many_ends_it() -> None:
    """Three pairs, and for each what nobody marked and the one label."""
    fits, breaks = UnitizingAlpha(limit=6), UnitizingAlpha(limit=5)
    fits.add(*SAME)
    fits.add(*SAME)

    with pytest.raises(PermanentIaaError) as caught:
        breaks.add(*SAME)

    assert caught.value.reason == "too_many_pairs"


def test_a_label_of_a_later_text_is_a_cell_as_well() -> None:
    measure = UnitizingAlpha(limit=3)
    measure.add(10, {0: [(0, 4, "P")], 1: []})
    measure.add(10, {0: [], 1: [(0, 4, "Q")]})

    with pytest.raises(PermanentIaaError):
        measure.add(10, {0: [(0, 4, "R")], 1: []})


def test_many_labels_are_refused_before_they_fill_the_memory() -> None:
    """273 annotators and 500 labels: 37,128 pairs, but 18.6 million lengths to keep."""
    spans = [(n, n + 1, f"L{n}") for n in range(500)]
    measure = UnitizingAlpha()

    tracemalloc.start()
    try:
        with pytest.raises(PermanentIaaError) as caught:
            measure.add(500, dict.fromkeys(range(273), spans))
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()

    assert caught.value.reason == "too_many_pairs"
    assert peak < 200 * 1024 * 1024
