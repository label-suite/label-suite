"""What the reviewer's list writes of an answer (spec review-unit-list "標記結果是那一列本人的答案";
system-design §標記結果怎麼寫)."""

import tracemalloc
from collections.abc import Sequence
from typing import Any

import pytest

from app.modules.task.answer_excerpt import (
    EXCERPT_LENGTH,
    AnsweredForm,
    excerpt,
    label_text,
    shortened,
)
from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_names import LabelNames

NAMES = LabelNames("label_list", [{"name": name} for name in ("正面", "負面", "ORG", "LOC", "T")])
TREE = LabelNames(
    "label_tree", [{"id": "a", "name": "餐點", "children": [{"id": "1", "name": "份量"}]}]
)


def _written(presentation: Presentation, value: Any, **how: Any) -> list[list[str]] | None:
    form = AnsweredForm(presentation, how.get("names", NAMES), tuple(how.get("dimensions", ())))
    return excerpt(form, value)


def _spans(*spans: tuple[str, str]) -> dict[str, Any]:
    return {"spans": [{"text": text, "label": label} for text, label in spans]}


def _triples(*triples: Sequence[str]) -> dict[str, Any]:
    made = []
    for subject, words, object_, *kind in triples:
        parts = {"subject": subject, "relation": words, "object": object_}
        relation: dict[str, Any] = {name: {"text": text} for name, text in parts.items()}
        made.append(relation | ({"type": kind[0]} if kind else {}))
    return {"triples": made}


def _scores(**scores: float) -> dict[str, Any]:
    return {"scores": [{"dimension": name, "value": value} for name, value in scores.items()]}


# --- 每一種呈現方式 ---------------------------------------------------------------------


def test_labels_are_one_line_with_the_whole_path_of_each() -> None:
    assert _written("labels", {"paths": [["正面"], ["負面"]]}) == [["正面, 負面"]]
    assert _written("labels", {"paths": [["a", "1"]]}, names=TREE) == [["餐點 / 份量"]]


@pytest.mark.parametrize(
    ("scores", "dimensions", "line"),
    [
        ({"x": 5}, ["x"], "5"),
        ({"x": 5.0}, ["x"], "5"),
        ({"x": 5.5}, ["x"], "5.5"),
        ({"x": 0.1}, ["x"], "0.1"),
        ({"x": -0.0}, ["x"], "0"),
        ({"b": 5.5, "a": 4}, ["a", "b"], "[4, 5.5]"),
    ],
)
def test_one_score_is_a_number_and_several_are_a_list_in_the_settings_order(
    scores: dict[str, float], dimensions: list[str], line: str
) -> None:
    assert _written("scores", _scores(**scores), dimensions=dimensions) == [[line]]


def test_a_span_and_a_relation_have_a_line_each_in_pieces_that_stay_together() -> None:
    """Scenario: 詞與關係一行一個, the first three."""
    spans = _spans(("台積電", "ORG"), ("台北", "LOC"))
    triples = _triples(
        ("阿司匹靈", "可以治療", "頭痛", "治療"), ("阿司匹靈", "治療", "發燒", "治療")
    )

    assert _written("spans", spans) == [["台積電", "(ORG)"], ["台北", "(LOC)"]]
    assert _written("relations", triples) == [
        ["阿司匹靈→", "頭痛", "(治療)"],
        ["阿司匹靈→", "發燒", "(治療)"],
    ]


def test_a_relation_without_a_type_has_the_words_that_show_it() -> None:
    assert _written("relations", _triples(("雨", "造成", "淹水"))) == [["雨→", "淹水", "(造成)"]]


def test_a_text_is_written_as_it_is() -> None:
    assert _written("text", {"text": "第一行\n第二行"}) == [["第一行\n第二行"]]


@pytest.mark.parametrize(
    ("presentation", "value"),
    [
        *((each, None) for each in ("labels", "scores", "spans", "relations", "text")),
        ("labels", {"paths": []}),
        ("scores", {"scores": []}),
        ("spans", {"spans": []}),
        ("relations", {"triples": []}),
        ("text", {"text": ""}),
    ],
)
def test_nothing_answered_is_nothing_and_no_empty_line(
    presentation: Presentation, value: Any
) -> None:
    assert _written(presentation, value, dimensions=["x"]) is None


def test_a_label_the_settings_do_not_have_is_a_fault() -> None:
    with pytest.raises(LookupError):
        _written("labels", {"paths": [["gone"]]})


# --- 四十個字元 -------------------------------------------------------------------------


def test_the_third_of_three_items_is_cut_where_the_forty_characters_end() -> None:
    """Scenario: 詞與關係一行一個, the fourth: 18, 18 and 18 characters."""
    names = [letter * 15 for letter in "甲乙丙"]

    written = _written("spans", _spans(*((name, "T") for name in names)))

    assert all(len(f"{name}(T)") == 18 for name in names)
    assert written == [[names[0], "(T)"], [names[1], "(T)"], ["丙丙丙丙…"]]


def test_when_two_items_fill_it_the_second_says_that_there_are_more() -> None:
    """Scenario: 詞與關係一行一個, the fifth: 20, 20 and 20 characters."""
    names = [letter * 17 for letter in "甲乙丙"]

    written = _written("spans", _spans(*((name, "T") for name in names)))
    only_two = _written("spans", _spans(*((name, "T") for name in names[:2])))

    assert written == [[names[0], "(T)"], [names[1], "(T)…"]]
    assert only_two == [[names[0], "(T)"], [names[1], "(T)"]]


@pytest.mark.parametrize("letter", ["字", "a", "\N{GRINNING FACE}"])
def test_forty_characters_are_whole_and_forty_one_are_not(letter: str) -> None:
    """Scenario: 很長的標記結果只寫四十個字元. Characters are code points."""
    assert _written("text", {"text": letter * 40}) == [[letter * 40]]
    assert _written("text", {"text": letter * 41}) == [[letter * 40 + "…"]]


def test_the_pieces_count_together_and_a_cut_may_fall_into_any() -> None:
    subject, object_ = "主" * 20, "客" * 30

    assert _written("relations", _triples((subject, "x", object_))) == [
        [f"{subject}→", "客" * 19 + "…"]
    ]
    assert _written("relations", _triples((subject, "x", "客" * 19), ("a", "b", "c"))) == [
        [f"{subject}→", "客" * 19 + "…"]
    ]


def test_labels_and_scores_are_cut_as_one_text() -> None:
    names = LabelNames("tag_list", ["甲" * 25, "乙" * 25])
    many = {f"d{number}": 1.25 for number in range(30)}

    assert _written("labels", {"paths": [["甲" * 25], ["乙" * 25]]}, names=names) == [
        ["甲" * 25 + ", " + "乙" * 13 + "…"]
    ]
    [[scores]] = _written("scores", _scores(**many), dimensions=list(many)) or [[""]]
    assert scores == "[1.25, 1.25, 1.25, 1.25, 1.25, 1.25, 1.2…"


def test_half_of_a_character_can_be_sent_all_the_same() -> None:
    [[written]] = _written("text", {"text": "a\ud83d"}) or [[""]]

    assert written.encode() == "a\N{REPLACEMENT CHARACTER}".encode()


@pytest.mark.parametrize(
    ("presentation", "value"),
    [
        ("text", {"text": "x" * (5 << 20)}),
        ("labels", {"paths": [["正面"]] * 200_000}),
        ("spans", {"spans": [{"text": "x" * 20, "label": "T"}] * 200_000}),
        ("relations", {"triples": _triples(("a" * 20, "b", "c"))["triples"] * 200_000}),
        ("spans", {"spans": [{"text": "x" * (5 << 20), "label": "T"}]}),
    ],
)
def test_a_large_answer_is_not_written_out_first(presentation: Presentation, value: Any) -> None:
    tracemalloc.start()
    try:
        written = _written(presentation, value)
        _, most = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()

    assert written is not None
    assert sum(len(piece) for line in written for piece in line) == EXCERPT_LENGTH + 1
    assert most < 64 * 1024


# --- 名稱 -------------------------------------------------------------------------------


def test_the_name_of_a_count_is_shortened_the_same_way() -> None:
    """Scenario: 分布統計依次數排序, the second: a name of 41 characters."""
    assert label_text(("餐點", "份量")) == "餐點 / 份量"
    assert (shortened("名" * 40), shortened("名" * 41)) == ("名" * 40, "名" * 40 + "…")


@pytest.mark.parametrize(
    ("presentation", "value", "written"),
    [
        ("labels", {"paths": [["正面"]]}, [["正面"]]),
        ("scores", _scores(x=1), [["1"]]),
        ("spans", _spans(("x", "T")), [["x", "(T)"]]),
        ("relations", _triples(("a", "b", "c")), [["a→", "c", "(b)"]]),
        ("text", {"text": "x"}, [["x"]]),
    ],
)
def test_the_form_alone_decides(
    presentation: Presentation, value: Any, written: list[list[str]]
) -> None:
    """``probe_output`` could be any of them: nothing here is told what it is called (Rule 5)."""
    assert _written(presentation, value, dimensions=["x"]) == written
