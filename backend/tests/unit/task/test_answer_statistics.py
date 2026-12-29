"""The statistics both pages use (specs 04-01 第 70–72 條, 03-03 §標記結果; reviewer-list-rows D4).

The numbers are compared with ones worked out by hand or by a plain count of everything at once.
"""

import math
import random
from collections import Counter
from collections.abc import Sequence
from typing import Any

import pytest

from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_names import LabelNames
from app.modules.task.answer_statistics import (
    MOST_RELATIONS,
    OutputStatistics,
    OutputTally,
    RelationsBy,
    RelationShare,
    most_frequent,
    relation_name,
)

LABELS = LabelNames("label_list", [{"name": name} for name in ("正面", "負面", "中立")])
TREE = LabelNames(
    "label_tree",
    [
        {"id": "a", "name": "餐點", "children": [{"id": "1", "name": "好"}]},
        {"id": "b", "name": "服務", "children": [{"id": "1", "name": "好"}]},
    ],
)


def _paths(*paths: Sequence[str]) -> dict[str, Any]:
    return {"paths": [list(path) for path in paths]}


def _scores(**scores: float) -> dict[str, Any]:
    return {"scores": [{"dimension": name, "value": value} for name, value in scores.items()]}


def _spans(*labels: str) -> dict[str, Any]:
    return {"spans": [{"text": "x", "label": label} for label in labels]}


def _relation(subject: str, words: str, object_: str, kind: str | None = None) -> dict[str, Any]:
    parts = {"subject": subject, "relation": words, "object": object_}
    relation: dict[str, Any] = {name: {"text": text} for name, text in parts.items()}
    return relation if kind is None else relation | {"type": kind}


def _tallied(
    presentation: Presentation, *values: dict[str, Any] | None, **how: Any
) -> OutputStatistics:
    tally = OutputTally(presentation, **how)
    for value in values:
        tally.add(value, bypassed=False)
    return tally.result()


def _labels(statistics: OutputStatistics) -> list[tuple[tuple[str, ...], int]]:
    return [(each.path, each.count) for each in statistics.labels]


# --- 每一種呈現方式 ---------------------------------------------------------------------


def test_labels_are_counted_the_most_frequent_first() -> None:
    found = _tallied("labels", _paths(["正面"]), _paths(["負面"]), _paths(["正面"]), names=LABELS)

    assert _labels(found) == [(("正面",), 2), (("負面",), 1)]


def test_labels_of_the_same_count_are_in_the_order_of_the_settings() -> None:
    found = _tallied("labels", _paths(["中立"], ["負面"]), _paths(["正面"]), names=LABELS)

    assert [path for path, _ in _labels(found)] == [("正面",), ("負面",), ("中立",)]


def test_two_labels_of_one_name_are_counted_apart() -> None:
    found = _tallied("labels", _paths(["a", "1"], ["b", "1"]), _paths(["b", "1"]), names=TREE)

    assert _labels(found) == [(("服務", "好"), 2), (("餐點", "好"), 1)]


def test_the_types_of_spans_are_counted_each_time() -> None:
    found = _tallied("spans", _spans("負面", "負面"), _spans("正面"), names=LABELS)

    assert _labels(found) == [(("負面",), 2), (("正面",), 1)]


def test_scores_have_the_population_standard_deviation() -> None:
    found = _tallied("scores", *(_scores(x=value) for value in (4, 4, 5)), dimensions=["x"])

    [dimension] = found.dimensions
    assert dimension.mean == pytest.approx(13 / 3)
    assert dimension.std == pytest.approx(math.sqrt(2 / 9))
    assert dimension.lower == pytest.approx(13 / 3 - 1.5 * math.sqrt(2 / 9))
    assert dimension.upper == pytest.approx(13 / 3 + 1.5 * math.sqrt(2 / 9))
    assert (round(dimension.lower, 3), round(dimension.upper, 3)) == (3.626, 5.04)


def test_dimensions_are_in_the_order_of_the_settings_and_only_those_somebody_scored() -> None:
    found = _tallied("scores", _scores(b=1, a=2), _scores(a=4), dimensions=["a", "nobody", "b"])

    assert [(each.name, each.mean) for each in found.dimensions] == [("a", 3), ("b", 1)]


def test_one_answer_alone_deviates_by_nothing() -> None:
    """Scenario: 標準差為零顯綠 rests on it."""
    [dimension] = _tallied("scores", _scores(x=0.1), dimensions=["x"]).dimensions

    assert (dimension.mean, dimension.std) == (0.1, 0)
    assert (dimension.lower, dimension.upper) == (0.1, 0.1)


def test_a_text_has_no_statistics() -> None:
    found = _tallied("text", {"text": "anything"})

    assert (found.labels, found.dimensions, found.relations) == ((), (), ())


def test_who_could_not_tell_is_counted_and_nothing_he_wrote() -> None:
    tally = OutputTally("scores", dimensions=["x"])
    tally.add(_scores(x=3), bypassed=False)
    tally.add(None, bypassed=True)
    tally.add(_scores(x=100), bypassed=True)
    tally.add(None, bypassed=False)

    found = tally.result()

    assert found.bypassed == 2
    assert [each.mean for each in found.dimensions] == [3]


def test_a_label_the_settings_do_not_have_is_a_fault() -> None:
    with pytest.raises(LookupError):
        _tallied("labels", _paths(["gone"]), names=LABELS)


# --- 關係 -------------------------------------------------------------------------------

CAUSES = _relation("雨", "造成", "淹水", "causes")
CAUSES_TOO = _relation("風", "導致", "停電", "causes")
SHOWN = _relation("雨", "造成", "淹水")


def test_a_relation_is_called_by_its_type_or_by_its_words() -> None:
    assert (relation_name(CAUSES), relation_name(SHOWN)) == ("causes", "造成")


def test_relations_are_counted_whole_and_keep_where_they_first_came() -> None:
    found = _tallied(
        "relations", {"triples": [CAUSES_TOO]}, None, {"triples": [CAUSES, CAUSES, CAUSES_TOO]}
    )

    # The same count: the one that came first is first.
    assert [(each.answer, each.entry, each.count) for each in found.relations] == [
        (0, 0, 2),
        (2, 0, 2),
    ]
    assert found.relation_kinds == 2


def test_where_a_part_ends_makes_another_relation() -> None:
    one, other = _relation("ab", "c", "d"), _relation("a", "bc", "d")

    assert _tallied("relations", {"triples": [one, other]}).relation_kinds == 2


def _made_up(seed: int, answers: int = 12) -> list[dict[str, Any]]:
    """Return answers whose relations come again, some far more often than others."""
    chosen = random.Random(seed)  # noqa: S311 - made-up answers
    return [
        {
            "triples": [
                _relation(
                    f"s{chosen.randrange(9)}",
                    f"r{int(chosen.paretovariate(1)) % 40}",
                    f"o{chosen.randrange(4)}",
                )
                for _ in range(chosen.randrange(60))
            ]
        }
        for _ in range(answers)
    ]


def test_counting_by_name_adds_up_the_kinds_of_each_name() -> None:
    """clarification A-5: the reviewer's list counts names and the results page whole relations."""
    answers = _made_up(1)
    whole = _tallied("relations", *answers)
    named = _tallied("relations", *answers, relations_by="name")

    def name(answer: int, entry: int) -> str:
        return relation_name(answers[answer]["triples"][entry])

    added: Counter[str] = Counter()
    for each in whole.relations:
        added[name(each.answer, each.entry)] += each.count
    assert {name(each.answer, each.entry): each.count for each in named.relations} == added


def _in_shares(
    answers: list[dict[str, Any]], by: RelationsBy, most: int, asked: int | None
) -> tuple[list[tuple[int, int, int]], int, int]:
    """Count in as many readings as it takes; return the relations, the kinds and the readings."""
    waiting, results, readings = [RelationShare()], [], 0
    while waiting:
        tally = OutputTally("relations", relations_by=by, share=waiting.pop(), most_relations=most)
        for answer in answers:
            tally.add(answer, bypassed=False)
        waiting += tally.shares()
        results.append(tally.result(most_relations=asked))
        readings += 1
    found = most_frequent((each for result in results for each in result.relations), asked)
    kinds = sum(result.relation_kinds for result in results)
    return [(each.answer, each.entry, each.count) for each in found], kinds, readings


@pytest.mark.parametrize("by", ["relation", "name"])
@pytest.mark.parametrize("asked", [None, 10])
@pytest.mark.parametrize("seed", range(5))
def test_too_many_kinds_are_counted_in_shares_with_the_same_result(
    by: RelationsBy, asked: int | None, seed: int
) -> None:
    answers = _made_up(seed)

    at_once, kinds, once = _in_shares(answers, by, MOST_RELATIONS, asked)
    in_shares, kinds_too, readings = _in_shares(answers, by, 5, asked)

    assert once == 1
    assert readings > 4
    assert (in_shares, kinds_too) == (at_once, kinds)


def test_no_more_kinds_than_allowed_are_kept() -> None:
    tally = OutputTally("relations", most_relations=8)
    tally.add({"triples": [_relation(f"{n}", "r", "o") for n in range(500)]}, bypassed=False)

    assert tally.result().relation_kinds <= 8


# --- 名單以外的輸出類型 -----------------------------------------------------------------


@pytest.mark.parametrize(
    ("presentation", "value", "how"),
    [
        ("labels", _paths(["正面"]), {"names": LABELS}),
        ("scores", _scores(x=1), {"dimensions": ["x"]}),
        ("spans", _spans("正面"), {"names": LABELS}),
        ("relations", {"triples": [SHOWN]}, {}),
        ("text", {"text": "x"}, {}),
    ],
)
def test_the_form_alone_decides(
    presentation: Presentation, value: dict[str, Any], how: dict[str, Any]
) -> None:
    """``probe_output`` could be any of them: nothing here is told what it is called (Rule 5)."""
    found = _tallied(presentation, value, value, **how)

    counted = [*found.labels, *found.relations]
    assert [each.count for each in counted] == [2] * len(counted)
    assert len(counted) + len(found.dimensions) == (0 if presentation == "text" else 1)
