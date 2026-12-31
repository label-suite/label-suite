"""The shared list of rulings and the answers they end with is sound itself (annotation-arbitration
D5; spec final-answer "兩邊跑同一份最後答案的案例").

Both sides trust ``tests/contracts/final_answer_cases.json``, so a case on an answer nobody can have
sent, one the platform would not give the browser, or a shape nobody wrote a case for would prove
nothing. What the platform makes of the cases is in ``test_final_answer.py``.
"""

import json
from pathlib import Path
from typing import Any, get_args

import pytest

from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_values import check_answer_payload
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.schemas.arbitration import ArbitrationData
from app.modules.task.work_states import ARBITRATION_CHOICES
from tests.unit.task.test_answer_check import CASES as SHARED

DOCUMENT: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "final_answer_cases.json").read_text("utf-8")
)
CASES: list[dict[str, Any]] = DOCUMENT["cases"]
BY_NAME = {case["name"]: case for case in CASES}
TASKS: dict[str, Any] = SHARED["tasks"] | DOCUMENT["tasks"]
MADE_UP: dict[str, Any] = SHARED["madeUpTypes"]
ANSWER = {"outputType", "value", "bypassed", "bypassReason"}


def _like(output_type: str) -> str:
    found: str = MADE_UP.get(output_type, {}).get("like", output_type)
    return found


def _shape(output_type: str) -> str:
    return OUTPUT_TYPE_CATALOG.answer_format(_like(output_type)).presentation


def _items(case: dict[str, Any]) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = case["arbitration"]["items"]
    return found


def _missing(cases: list[dict[str, Any]]) -> set[object]:
    """Return what no case is about, of everything the two sides have to agree on."""
    shapes = get_args(Presentation.__value__)
    wanted: set[object] = {
        (shape, choice) for shape in shapes for choice in ("annotator", "reviewer")
    }
    wanted |= {
        *("neither", None, "accept", "modify", "bypass", "overlap", "too_many", "leaving"),
        *("undecidable with", "a whole range", "a whole relation", "one entry", "an empty list"),
        *("a pair", "a dialogue", "no place", "agreed relations", "relations of one side"),
    }
    found: set[object] = set()
    for case in cases:
        text = json.dumps(case, ensure_ascii=False)
        found |= {"a pair"} if '"segment": 1' in text else set()
        found |= {"a dialogue"} if '"utterance": 2' in text else set()
        found |= {"agreed relations"} if case["arbitration"]["agreedRelations"] else set()
        for each in _items(case):
            shape = _shape(each["outputType"])
            whole = {"spans": "a whole range", "relations": "a whole relation"}.get(shape)
            found |= {each["reviewerDecision"], whole if each["isWhole"] else "one entry"}
            sides = [each["annotator"], each["reviewer"]]
            found |= {"relations of one side"} if any(s["relationUses"] for s in sides) else set()
            spans = [s for side in sides for s in (side["value"] or {}).get("spans", ())]
            found |= {"no place"} if any("start" not in span for span in spans) else set()
        for picked in case["selections"]:
            for each, choice in zip(_items(case), picked["choices"], strict=True):
                found |= {choice, (_shape(each["outputType"]), choice)}
            found |= {error["code"] for error in picked["errors"]}
            found |= {"leaving"} if picked["leaving"] else set()
            found |= {"undecidable with"} if picked["undecidableWith"] else set()
            values = [each["value"] for each in picked["final"] or ()]
            found |= {"an empty list"} if {"triples": []} in values else set()
    return wanted - found


def test_the_cases_cover_every_shape_choice_and_kind_of_item() -> None:
    assert _missing(CASES) == set()
    assert len(BY_NAME) == len(CASES)


@pytest.mark.parametrize("shape", get_args(Presentation.__value__))
def test_a_shape_without_a_case_is_noticed(shape: str) -> None:
    """Scenario: 兩邊跑同一份最後答案的案例, when one shape is taken out."""
    left = [case for case in CASES if all(_shape(e["outputType"]) != shape for e in _items(case))]

    assert _missing(left)


def _wrong(answers: list[dict[str, Any]], *, submitted: bool) -> tuple[Any, ...]:
    payload = {
        "outputs": [
            {
                "kind": _like(each["outputType"]),
                "value": each["value"],
                "bypassed": each["bypassed"],
                "bypass_reason": each["bypassReason"],
            }
            for each in answers
        ]
    }
    return check_answer_payload(
        payload,
        OUTPUT_TYPE_CATALOG,
        draft=False,
        bypass_reason_required=submitted,
        empty_lists_allowed=not submitted,
        expected_dimensions=None,
        expected_outputs=None,
    )


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_answer_can_have_been_sent_and_every_final_one_be_stored(
    case: dict[str, Any],
) -> None:
    review = [{name: each[name] for name in ANSWER} for each in case["review"]]

    assert _wrong(case["answer"], submitted=True) == ()
    assert _wrong(review, submitted=False) == ()
    for picked in case["selections"]:
        assert _wrong(picked["final"] or [], submitted=False) == () or picked["final"] is None


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_arbitration_is_one_the_platform_can_give(case: dict[str, Any]) -> None:
    """Scenario: 預覽用真的回應算也相同: the browser's input is the response's own form."""
    given = ArbitrationData.model_validate(case["arbitration"], by_alias=True)

    assert given.model_dump(mode="json", by_alias=True) == case["arbitration"]


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_case_is_written_whole(case: dict[str, Any]) -> None:
    assert set(case) == {"name", "task", "answer", "review", "arbitration", "selections"}
    types = TASKS[case["task"]]["outputs"]
    assert [each["outputType"] for each in case["answer"]] == types
    assert [each["outputType"] for each in case["review"]] == types
    assert all(set(each) == ANSWER for each in case["answer"])
    assert all(set(each) == ANSWER | {"decision", "reason"} for each in case["review"])
    for picked in case["selections"]:
        assert set(picked) == {"choices", "errors", "final", "leaving", "undecidableWith"}
        assert len(picked["choices"]) == len(_items(case))
        assert set(picked["choices"]) <= {*ARBITRATION_CHOICES, None}
        is_open = bool({"neither", None} & set(picked["choices"])) or bool(picked["errors"])
        assert (picked["final"] is None) is is_open
        if picked["final"] is not None:
            assert [each["outputType"] for each in picked["final"]] == types


def test_two_units_differ_in_nothing_but_what_a_relation_uses() -> None:
    """Scenarios: 無法裁決之前加的實體也算用到; 整個類型一項裡只有一筆關係不列入.

    The two arbitrations of a pair are the same but for the ends one relation uses, so the browser
    cannot tell what else the reviewer had marked.
    """
    pairs = [
        "a relation of the reviewer {} an entity he marked before he could not decide",
        "one of two relations of a whole output type, {} the entity it uses",
    ]
    for name in pairs:
        one, other = (
            json.dumps(BY_NAME[name.format(each)]["arbitration"]) for each in ("with", "without")
        )
        ends = '["subject", "object"]'
        assert one != other
        assert '["subject"]' in other
        assert one == other.replace('["subject"]', ends)


def test_the_list_repeats_nothing_marked_in_an_error() -> None:
    errors = [picked["errors"] for case in CASES for picked in case["selections"]]

    assert "CANARY" not in json.dumps(errors)


# --- what the project leader makes of an item nobody took a side of (final-exceptions E2) ------

UNITS = {each["name"]: each for each in (*CASES, *DOCUMENT["units"])}
RESOLUTIONS: list[dict[str, Any]] = DOCUMENT["resolutions"]
CUSTOM: dict[str, Any] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "custom_answer_cases.json").read_text("utf-8")
)
OWN: list[dict[str, Any]] = CUSTOM["cases"]


def _missing_resolutions(resolutions: list[dict[str, Any]]) -> set[object]:
    """Return which way to resolve an item no case has, for every shape."""
    shapes = get_args(Presentation.__value__)
    wanted: set[object] = {(shape, how) for shape in shapes for how in ("exclude", "custom")}
    wanted |= {"left out as a whole", "leaving", "undecidable with", "still open", "a made-up type"}
    found: set[object] = set()
    for each in resolutions:
        for item, choice in zip(_items(UNITS[each["of"]]), each["choices"], strict=True):
            found |= {(_shape(item["outputType"]), choice)}
            found |= {"a made-up type"} if item["outputType"] in MADE_UP else set()
        found |= (
            {"left out as a whole"} if any(e["item"] is None for e in each["excluded"]) else (set())
        )
        found |= {"leaving"} if each["leaving"] else set()
        found |= {"undecidable with"} if each["undecidableWith"] else set()
        found |= {"still open"} if each["final"] is None else set()
    return wanted - found


def test_the_resolutions_cover_every_shape() -> None:
    """Scenario: 收尾之後每一種形狀都組得出來, the list itself."""
    assert _missing_resolutions(RESOLUTIONS) == set()
    assert len({each["name"] for each in RESOLUTIONS}) == len(RESOLUTIONS)
    for shape in get_args(Presentation.__value__):
        left = [
            each
            for each in RESOLUTIONS
            if all(_shape(item["outputType"]) != shape for item in _items(UNITS[each["of"]]))
        ]
        assert _missing_resolutions(left)


@pytest.mark.parametrize("unit", DOCUMENT["units"], ids=lambda unit: unit["name"])
def test_every_unit_can_have_been_reviewed(unit: dict[str, Any]) -> None:
    assert set(unit) == {"name", "task", "answer", "review", "arbitration"}
    test_every_arbitration_is_one_the_platform_can_give(unit)
    test_every_answer_can_have_been_sent_and_every_final_one_be_stored(unit | {"selections": []})


@pytest.mark.parametrize("each", RESOLUTIONS, ids=lambda each: each["name"])
def test_every_resolution_is_written_whole(each: dict[str, Any]) -> None:
    unit = UNITS[each["of"]]
    kinds, items = TASKS[unit["task"]]["outputs"], _items(unit)
    own = {one["outputType"] for one in each["custom"]}

    assert set(each) == {
        *("name", "of", "choices", "custom", "errors"),
        *("final", "excluded", "leaving", "undecidableWith"),
    }
    assert set(each["choices"]) <= {"annotator", "reviewer", "neither", "exclude", "custom"}
    # An answer of his own takes the place of every item of its output type, and of no other.
    assert [choice == "custom" for choice in each["choices"]] == [
        item["outputType"] in own for item in items
    ]
    left_out = [i for i, choice in zip(items, each["choices"], strict=True) if choice == "exclude"]
    assert [one["outputType"] for one in each["excluded"]] == [i["outputType"] for i in left_out]
    assert [one["item"] is None for one in each["excluded"]] == [i["isWhole"] for i in left_out]
    is_open = "neither" in each["choices"] or bool(each["errors"])
    assert (each["final"] is None) is is_open
    if each["final"] is not None:
        assert [one["outputType"] for one in each["final"]] == kinds
        # Of scores nothing is left either when each dimension was left out.
        touched = {i["outputType"] for i in left_out if i["isWhole"] or "scores" in str(i)}
        unanswered = {
            one["outputType"]
            for one in each["final"]
            if one["outputType"] in touched and one["value"] is None
        }
        answered = [one for one in each["final"] if one["outputType"] not in unanswered]
        assert not answered or _wrong(answered, submitted=False) == ()
        for one in each["final"]:
            if one["outputType"] in unanswered:
                assert (one["value"], one["bypassed"], one["bypassReason"]) == (None, False, "")


def test_the_answers_of_his_own_cover_every_shape_both_ways() -> None:
    """Scenario: 控制項填不出來的都不收, the list itself."""
    shapes = get_args(Presentation.__value__)

    def seen(cases: list[dict[str, Any]]) -> set[tuple[str, bool]]:
        return {(_shape(each["outputType"]), not each["errors"]) for each in cases}

    assert seen(OWN) == {(shape, taken) for shape in shapes for taken in (True, False)}
    for shape in shapes:
        assert seen([each for each in OWN if _shape(each["outputType"]) != shape]) != seen(OWN)
    codes = {error["code"] for each in OWN for error in each["errors"]}
    assert {"place_required", "not_connectable", "too_many", "overlap", "too_long"} <= codes
    assert len({each["name"] for each in OWN}) == len(OWN)


@pytest.mark.parametrize("each", OWN, ids=lambda each: each["name"])
def test_every_answer_of_his_own_is_written_whole(each: dict[str, Any]) -> None:
    assert set(each) == {
        *("name", "task", "item", "outputType", "given", "value", "bypassed", "errors"),
    }
    assert each["outputType"] in TASKS[each["task"]]["outputs"]
    assert each["item"] in SHARED["items"]
    assert (each["given"] is None) is (_shape(each["outputType"]) != "relations")
    assert "CANARY" not in json.dumps(each["errors"])
