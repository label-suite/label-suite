"""Unit tests of the shape of an answer (annotation-history D7).

Covers the first six requirements of the spec ``annotation-answer-format`` and its scenario
"平台沒有的輸出類型照登錄檢查". The answers are in ``tests/contracts/answer_value_cases.json``,
which the browser is to read as well; its names say which scenario a case belongs to.
"""

import copy
import json
from pathlib import Path
from typing import Any, get_args

import pytest

from app.modules.task.answer_values import (
    AnswerProblem,
    AnswerProblemCode,
    answer_entries,
    check_answer_payload,
    dimension_names,
    merge_key,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from tests.support.output_entries import output_entry

CASES: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "answer_value_cases.json").read_text("utf-8")
)
GOOD_VALUES: dict[str, Any] = {
    "labels": {"paths": [["one", "two"]]},
    "scores": {"scores": [{"dimension": "one", "value": 1}]},
    "spans": {"spans": [{"label": "one", "text": "x", "start": 0, "end": 1}]},
    "relations": {
        "triples": [{"subject": {"text": "a"}, "relation": {"text": "b"}, "object": {"text": "c"}}]
    },
    "text": {"text": "x"},
}
WRONG_VALUES: dict[str, Any] = {
    "labels": {"paths": [["one", 2]]},
    "scores": {"scores": [{"dimension": "one", "value": float("nan")}]},
    "spans": {"spans": [{"label": "one", "text": "x", "start": 1, "end": 1}]},
    "relations": {"triples": [{"subject": {"text": "a"}, "relation": {"text": "b"}}]},
    "text": {"text": None},
}


def _named(group: str) -> list[Any]:
    return [pytest.param(case, id=case["name"]) for case in CASES[group]]


def _check(payload: object, catalog: OutputTypeCatalog = OUTPUT_TYPE_CATALOG, **over: Any) -> Any:
    conditions: dict[str, Any] = {
        "draft": False,
        "bypass_reason_required": True,
        "empty_lists_allowed": False,
        "expected_dimensions": None,
        "expected_outputs": None,
    }
    return check_answer_payload(payload, catalog, **(conditions | over))


def _output(kind: str, value: object, **over: Any) -> dict[str, Any]:
    return {"kind": kind, "value": value, "bypassed": False, "bypass_reason": ""} | over


@pytest.mark.parametrize("case", _named("payloads"))
def test_every_answer_of_the_shared_list(case: dict[str, Any]) -> None:
    before = copy.deepcopy(case["payload"])
    names, outputs = case["expectedDimensions"], case["expectedOutputs"]

    problems = _check(
        case["payload"],
        draft=case["draft"],
        bypass_reason_required=case["bypassReasonRequired"],
        empty_lists_allowed=case["emptyListsAllowed"],
        expected_dimensions=None if names is None else {k: tuple(v) for k, v in names.items()},
        expected_outputs=None if outputs is None else tuple(outputs),
    )

    assert problems == tuple(AnswerProblem(**problem) for problem in case["problems"])
    assert case["payload"] == before


def test_the_shared_list_covers_every_code_and_every_output_type() -> None:
    codes = {problem["code"] for case in CASES["payloads"] for problem in case["problems"]}
    complete = {
        output["kind"]
        for case in CASES["payloads"]
        if not case["problems"]
        for output in case["payload"]["outputs"]
    }

    assert codes == set(get_args(AnswerProblemCode.__value__))
    assert complete == set(OUTPUT_TYPE_CATALOG.keys())


@pytest.mark.parametrize("case", _named("sameEntry"))
def test_which_two_entries_are_the_same_one(case: dict[str, Any]) -> None:
    """同樣文字在兩個地方."""
    keys = [merge_key(case["presentation"], case[name]) for name in ("first", "second")]

    assert (keys[0] == keys[1]) is case["same"]
    assert len({*keys}) == (1 if case["same"] else 2)


@pytest.mark.parametrize("case", _named("offsets"))
def test_positions_count_code_points(case: dict[str, Any]) -> None:
    """表情符號後面的位置."""
    text, start, end = case["text"], case["start"], case["end"]
    units = text.encode("utf-16-le")

    assert text[start:end] == case["marked"]
    marked = units[case["utf16Start"] * 2 : case["utf16End"] * 2]
    assert marked.decode("utf-16-le") == case["marked"]


def test_a_place_in_a_dialogue_is_counted_from_its_turn() -> None:
    """Scenario: 對話串的位置從那一則算: nothing is added to a mark without a place."""
    text = "😀台積電"
    marks = [
        {"label": "ORG", "text": text[1:4], "start": 1, "end": 4, "utterance": 2},
        {"label": "ORG", "text": "台積電", "utterance": 2},
        {"label": "ORG", "text": "台積電"},
    ]
    payload = {
        "outputs": [
            {
                "kind": "entity_recognition",
                "value": {"spans": marks},
                "bypassed": False,
                "bypass_reason": "",
            }
        ]
    }
    before = copy.deepcopy(payload)

    assert (
        check_answer_payload(
            payload,
            OUTPUT_TYPE_CATALOG,
            draft=False,
            bypass_reason_required=True,
            empty_lists_allowed=False,
            expected_dimensions={},
            expected_outputs=("entity_recognition",),
        )
        == ()
    )
    assert payload == before


@pytest.mark.parametrize("presentation", sorted(GOOD_VALUES))
def test_an_output_type_nobody_ships_is_checked_by_its_registration(presentation: str) -> None:
    """平台沒有的輸出類型照登錄檢查."""
    catalog = OutputTypeCatalog.from_entries([output_entry("probe_output", presentation)])

    def problems(value: object) -> Any:
        names = {"probe_output": ("one",)}
        payload = {"outputs": [_output("probe_output", value)]}
        return _check(payload, catalog, expected_dimensions=names)

    assert problems(GOOD_VALUES[presentation]) == ()
    assert [p.code for p in problems(WRONG_VALUES[presentation])] == ["invalid_shape"]


def test_a_number_too_large_to_compute_with_is_no_score() -> None:
    value = {"scores": [{"dimension": "score", "value": 10**400}]}

    problems = _check({"outputs": [_output("single_dimension", value)]})

    assert [problem.code for problem in problems] == ["invalid_shape"]


def test_a_problem_holds_nothing_a_person_wrote() -> None:
    """錯誤不帶使用者的文字."""
    canary = "CANARY-text"
    payload = {
        "outputs": [
            _output("single_label", {"paths": [[canary], [canary, ""]]}),
            _output("multi_dimension", {"scores": [{"dimension": canary, "value": 1}]}),
            _output(
                "entity_recognition", {"spans": [{"label": canary, "text": canary, canary: 1}]}
            ),
            _output("free_text", {"text": canary, canary: canary}),
            _output("multi_label", None, bypass_reason=canary),
            {**_output("sequence_tagging", None), canary: canary},
            _output(canary, None),
        ],
        canary: canary,
    }

    problems = _check(payload, expected_dimensions={"multi_dimension": ("valence",)})

    assert {problem.code for problem in problems} == {"invalid_shape", "unknown_option", "required"}
    assert "CANARY" not in repr(problems)


def test_a_scoring_output_without_expected_dimensions_is_the_callers_mistake() -> None:
    payload = {"outputs": [_output("multi_dimension", GOOD_VALUES["scores"])]}

    with pytest.raises(ValueError, match="no expected dimensions"):
        _check(payload, expected_dimensions={"single_dimension": ("score",)})


def test_none_of_the_five_conditions_has_a_default() -> None:
    with pytest.raises(TypeError, match="5 required keyword-only arguments"):
        check_answer_payload({"outputs": []}, OUTPUT_TYPE_CATALOG)  # type: ignore[call-arg]


def _config(*outputs: tuple[str, dict[str, Any]]) -> dict[str, Any]:
    return {
        "input_type": "single",
        "outputs": [key for key, _ in outputs],
        "output_configs": dict(outputs),
    }


def _dimensions(*names: str) -> dict[str, Any]:
    return {"dimensions": [{"name": n, "min": 1, "max": 9, "step": 1} for n in names]}


def test_the_dimension_names_come_from_the_settings_in_their_order() -> None:
    config = _config(
        ("single_label", {"label_options": [{"name": "positive", "color": "#10B981"}]}),
        ("single_dimension", {"dimension_name": "split", "min": 1, "max": 5, "step": 1}),
        ("multi_dimension", _dimensions("valence", "arousal")),
    )

    assert dimension_names(config) == {
        "single_dimension": ("split",),
        "multi_dimension": ("valence", "arousal"),
    }


def test_settings_without_any_dimension_have_no_names() -> None:
    assert dimension_names(_config(("free_text", {"max_length": 10}))) == {}


def test_a_scoring_output_that_is_not_filled_in_has_no_name_but_is_known() -> None:
    """An answer to it is then refused because of its dimensions, not as a mistake."""
    assert dimension_names({"outputs": ["single_dimension", "multi_dimension"]}) == {
        "single_dimension": (),
        "multi_dimension": (),
    }


def test_the_names_follow_the_declared_fields_and_not_the_output_type() -> None:
    """An output type nobody ships declares a dimension under keys of its own."""
    shipped = json.loads(OUTPUT_SETTINGS_FILE.read_text("utf-8"))
    declarations = {entry["key"]: entry for entry in shipped["outputTypes"]}
    probe = copy.deepcopy(declarations["single_dimension"]) | {"key": "probe_output"}
    keys = {"name": "axis", "min": "low", "max": "high", "step": "every"}
    probe["fields"][0] |= {"key": "axis_field", "dimensionKeys": keys}
    catalog = OutputTypeCatalog.from_entries([output_entry("probe_output", "scores")])
    settings = OutputSettingsCatalog.from_data({**shipped, "outputTypes": [probe]}, catalog)

    names = dimension_names(_config(("probe_output", {"axis": "gold", "low": 0})), settings)

    assert names == {"probe_output": ("gold",)}


@pytest.mark.parametrize(
    ("presentation", "name", "entries"),
    [
        ("labels", "paths", [["A", "B"], ["C"]]),
        ("scores", "scores", [{"dimension": "d", "value": 1.5}]),
        ("spans", "spans", [{"label": "L", "text": "x", "start": 0, "end": 1}]),
        ("relations", "triples", [{"subject": {"text": "s"}}]),
    ],
)
def test_every_shape_gives_its_entries(presentation: Any, name: str, entries: list[Any]) -> None:
    """The names of the lists stay in one place, whoever goes through an answer."""
    assert answer_entries(presentation, {name: entries}) == entries


def test_a_text_has_no_entries() -> None:
    with pytest.raises(KeyError):
        answer_entries("text", {"text": "CANARY"})
