"""What two answers to one output type differ in (spec answer-diff; design D5).

``tests/contracts/answer_diff_cases.json`` has the answers and what is expected; the browser runs
the same list. The scenarios of the spec 04-02 are told here by the case that is about each, and
the mark of an answer, which only the platform makes, is told with them.
"""

import json
import re
import uuid
from typing import Any

import pytest

from app.modules.task.answer_diff import DiffItem, answer_mark, compare, mark_text
from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.output_types import OutputTypeCatalog
from tests.support.output_entries import output_entry
from tests.unit.task.test_answer_diff_cases import CASES

BY_NAME = {case["name"]: case for case in CASES}
ENDS = ("subject", "relation", "object")

LABELS = AnswerFormat("labels")
SCORES = AnswerFormat("scores")
SPANS = AnswerFormat("spans")
RELATIONS = AnswerFormat("relations")
TEXT = AnswerFormat("text")


def _stored(sent: dict[str, Any]) -> dict[str, Any]:
    """Return a sent answer as it is stored."""
    return {
        "value": sent["value"],
        "bypassed": sent["bypassed"],
        "bypass_reason": sent["bypassReason"],
    }


def _answer(value: object = None, *, reason: str | None = None) -> dict[str, Any]:
    return {"value": value, "bypassed": reason is not None, "bypass_reason": reason or ""}


def _form(case: dict[str, Any]) -> AnswerFormat:
    return AnswerFormat(case["format"]["presentation"], max_paths=case["format"]["maxPaths"])


def _sides(case: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any], AnswerFormat]:
    return _stored(case["annotator"]), _stored(case["reviewer"]), _form(case)


def _words(case: dict[str, Any], entry: object) -> list[str] | None:
    """Return the words of a differing span or relation as the shared list writes them."""
    if not isinstance(entry, dict) or "bypassed" in entry:
        return None
    marks = [entry[end] for end in ENDS] if "subject" in entry else [entry]
    return [mark_text(mark, case["texts"]) for mark in marks] if "text" in marks[0] else None


def _told(case: dict[str, Any]) -> list[dict[str, Any]]:
    """Return what the comparison of a case says, in the form of the shared list."""

    def sent(entry: Any) -> Any:
        if isinstance(entry, dict) and "bypass_reason" in entry:
            return {("bypassReason" if k == "bypass_reason" else k): v for k, v in entry.items()}
        return entry

    marks = case["format"]["presentation"] in ("spans", "relations")
    return [
        {
            "before": sent(item.before),
            "after": sent(item.after),
            "beforeWords": _words(case, item.before) if marks else None,
            "afterWords": _words(case, item.after) if marks else None,
        }
        for item in compare(*_sides(case)).items
    ]


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_case_of_the_shared_list(case: dict[str, Any]) -> None:
    """Scenario: 兩邊跑同一份案例, the platform's side."""
    diff = compare(*_sides(case))

    assert _told(case) == case["items"]
    assert diff.same is (case["items"] == [])
    assert len({item.item_key for item in diff.items}) == len(diff.items)


SCENARIOS = [
    pytest.param(["a score has no tolerance"], 1, id="[04-02-S218] 評分差異不套容差"),
    pytest.param(
        ["an entity of five characters with another type is two"],
        2,
        id="[04-02-S219] 實體改型別算兩項",
    ),
    pytest.param(
        ["a pair: the same place in the other text is another span, with that text's words"],
        2,
        id="[04-02-S305] 配對任務的差異項文字取自所在那一段",
    ),
    pytest.param(
        ["a pair: an end in the other text is another relation"],
        2,
        id="[04-02-S296] 配對任務的三元組差異分得出段落",
    ),
    pytest.param(["another type of a relation is two"], 2, id="[04-02-S333] 只改關係類型算兩項"),
    pytest.param(
        ["an end without a place goes by its words"], 2, id="[04-02-S334] 沒有位置的一端用文字比對"
    ),
    pytest.param(
        ["a dialogue: the same place in another turn is another entity"],
        2,
        id="[04-02-S336] 不同發言的同起訖實體不是同一筆",
    ),
    pytest.param(
        [
            "the same word between them at two places are two relations",
            "a dialogue: the word between them in two turns are two relations",
        ],
        1,
        id="[04-02-S352] 同一個關係觸發詞在兩個位置是兩筆",
    ),
    pytest.param(
        ["a dialogue: relations without any place in two turns are two"],
        1,
        id="[04-02-S353] 沒有位置的同樣文字在兩則發言是兩筆",
    ),
]


@pytest.mark.parametrize(("names", "count"), SCENARIOS)
def test_the_scenarios_of_the_spec(names: list[str], count: int) -> None:
    for name in names:
        assert len(compare(*_sides(BY_NAME[name])).items) == count
        assert _told(BY_NAME[name]) == BY_NAME[name]["items"]


def _span(label: str, segment: int) -> dict[str, Any]:
    return {"label": label, "text": "台積電", "start": 0, "end": 3, "segment": segment}


@pytest.mark.parametrize(
    "label",
    [
        pytest.param("B-ORG", id="[04-02-S294] 配對任務的差異比對分得出段落"),
        pytest.param("company", id="[04-02-S295] 配對任務的實體差異分得出段落"),
    ],
)
def test_a_span_moved_to_the_other_text_of_a_pair_is_two(label: str) -> None:
    first, second = _span(label, 0), _span(label, 1)

    diff = compare(_answer({"spans": [first]}), _answer({"spans": [second]}), SPANS)

    assert [(item.before, item.after) for item in diff.items] == [(first, None), (None, second)]


def test_changing_the_type_of_an_entity_leaves_its_relations_alone() -> None:
    """[04-02-S335] 改實體類型不影響關係的差異."""
    entity = {"text": "台積電", "label": "company", "start": 0, "end": 3}
    changed = entity | {"label": "person"}
    ends = {"relation": {"text": "在"}, "object": {"text": "台北", "label": "place"}}

    entities = compare(_answer({"spans": [entity]}), _answer({"spans": [changed]}), SPANS)
    relations = compare(
        _answer({"triples": [{"subject": entity, **ends}]}),
        _answer({"triples": [{"subject": changed, **ends}]}),
        RELATIONS,
    )

    assert len(entities.items) == 2
    assert relations.same


def test_an_output_type_nobody_ships_is_compared_like_any_other() -> None:
    """Scenario: 虛構的輸出類型照樣比: only the registered shape is looked at."""
    entry = output_entry("made_up", "spans")
    form = OutputTypeCatalog.from_entries([entry]).answer_format("made_up")
    one = {"label": "x", "text": "a", "start": 0, "end": 1}

    diff = compare(_answer({"spans": [one]}), _answer(), form)

    assert [(item.before, item.after) for item in diff.items] == [(one, None)]


def test_the_key_of_an_item_is_the_same_every_time_and_not_that_of_another() -> None:
    """The points in dispute will go by it (#1350)."""
    spans = [_span("x", 0), _span("x", 1), {"label": "x", "text": "台積電"}]

    def keys(order: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
        diff = compare(_answer({"spans": order}), _answer(), SPANS)
        return {item.item_key: item.before for item in diff.items}

    assert keys(spans) == keys(spans[::-1])
    assert len(keys(spans)) == 3
    [whole] = compare(_answer({"text": "a"}), _answer({"text": "b"}), TEXT).items
    [bypassed] = compare(_answer({"text": "a"}), _answer(reason=""), TEXT).items
    assert whole.item_key == bypassed.item_key
    assert isinstance(whole, DiffItem)


def test_the_words_come_from_where_the_mark_is() -> None:
    texts = ["甲乙丙", "丁戊己"]
    place = {"text": "wrong", "start": 1, "end": 3}

    assert mark_text(place, texts) == "乙丙"
    assert mark_text(place | {"segment": 1}, texts) == "戊己"
    assert mark_text(place | {"utterance": 2}, texts) == "戊己"
    assert mark_text({"text": "noted"}, texts) == "noted"
    assert mark_text({"text": "noted", "utterance": 2}, texts) == "noted"


# --- the mark of an answer --------------------------------------------------------------

TWO = [["a"], ["b", "c"]]


def test_a_mark_does_not_depend_on_the_order_and_tells_nothing() -> None:
    """Scenario: 只換順序不算改過."""
    mark = answer_mark(_answer({"paths": TWO}), LABELS)

    assert re.fullmatch(r"[0-9a-f]{64}", mark)
    assert answer_mark(_answer({"paths": TWO[::-1]}), LABELS) == mark
    assert answer_mark(_answer({"paths": [["a"], ["b"], ["c"]]}), LABELS) != mark


def test_a_mark_changes_with_the_reason_of_a_bypass() -> None:
    """A reviewer decided while reading that reason."""
    marks = {
        answer_mark(_answer(reason="看不懂"), LABELS),
        answer_mark(_answer(reason="太長"), LABELS),
        answer_mark(_answer(reason=""), LABELS),
        answer_mark(_answer(), LABELS),
    }

    assert len(marks) == 4


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_two_answers_have_one_mark_when_they_are_the_same(case: dict[str, Any]) -> None:
    annotator, reviewer, form = _sides(case)
    if annotator["bypassed"] and reviewer["bypassed"]:
        return  # The reasons differ; see above.

    same = answer_mark(annotator, form) == answer_mark(reviewer, form)

    assert same is (case["items"] == [])


def test_a_score_counts_in_the_mark_and_not_how_it_is_written() -> None:
    def mark(value: float) -> str:
        scores = json.loads(json.dumps([{"dimension": "x", "value": value}]))
        return answer_mark(_answer({"scores": scores}), SCORES)

    assert mark(3) == mark(3.0) != mark(3.1)
    assert uuid.UUID(mark(3)[:32])


@pytest.mark.parametrize("label", ["B-ORG", "company"])
def test_a_boundary_inside_a_word_is_compared_like_any_other(label: str) -> None:
    """[04-02-S101] 降級者的答案照常納入計算: the place is taken as it is stored.

    Without word boundaries to snap to, a span can end inside a word. Left alone it is no
    difference; moved to the end of the word it is the old one taken away and the new one added.
    """
    inside = {"label": label, "text": "台積", "start": 0, "end": 2}
    whole = {"label": label, "text": "台積電", "start": 0, "end": 3}
    annotator = _answer({"spans": [inside]})

    left_alone = compare(annotator, _answer({"spans": [dict(inside)]}), SPANS)
    moved = compare(annotator, _answer({"spans": [whole]}), SPANS)

    assert left_alone.same
    assert [(item.before, item.after) for item in moved.items] == [(inside, None), (None, whole)]
