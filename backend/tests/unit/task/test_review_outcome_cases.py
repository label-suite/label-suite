"""The shared list of reviews and what becomes of them is sound itself (annotation-review-submission
D2; spec review-submission "兩邊跑同一份案例").

Both sides trust ``tests/contracts/review_outcome_cases.json``, so a case on an answer nobody can
have submitted, or a shape or a decision nobody wrote a case for, would prove nothing.
"""

import json
from pathlib import Path
from typing import Any, get_args

import pytest

from app.modules.task.answer_formats import Presentation
from app.modules.task.answer_values import check_answer_payload
from app.modules.task.decision_payload import Decision
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from tests.unit.task.test_answer_check import CASES as SHARED

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "review_outcome_cases.json").read_text("utf-8")
)["cases"]
MADE_UP: dict[str, Any] = SHARED["madeUpTypes"]
PROBLEMS = {"decision_required", "answer_required", "answer_unchanged"}


def _shape(output_type: str) -> str:
    like = MADE_UP.get(output_type, {}).get("like", output_type)
    return OUTPUT_TYPE_CATALOG.answer_format(like).presentation


def _missing(cases: list[dict[str, Any]]) -> set[object]:
    """Return what no case is about, of everything the two sides have to agree on."""
    wanted: set[object] = {
        (shape, decision)
        for shape in get_args(Presentation.__value__)
        for decision in ("accept", "modify")
    }
    wanted |= {("decision", each) for each in (*get_args(Decision), None)}
    wanted |= {("stage", "dry_run", "finalized"), ("stage", "dry_run", "disputed")}
    wanted |= {("stage", "official_run", "finalized"), ("stage", "official_run", "disputed")}
    wanted |= {*PROBLEMS, "another problem", "several output types", "a pair", "a dialogue"}
    found: set[object] = {case["item"] for case in cases}
    for case in cases:
        for each in case["sent"]:
            found |= {
                (_shape(each["outputType"]), each["decision"]),
                ("decision", each["decision"]),
            }
        codes = {each["code"] for each in case["problems"]}
        found |= codes & PROBLEMS
        found |= {"another problem"} if codes - PROBLEMS else set()
        found |= {"several output types"} if len(case["sent"]) > 1 else set()
        if case["result"] is not None:
            found.add(("stage", case["runType"], case["result"]["state"]))
    return wanted - found


def test_the_cases_cover_every_shape_decision_stage_and_problem() -> None:
    assert _missing(CASES) == set()
    assert len({case["name"] for case in CASES}) == len(CASES)


@pytest.mark.parametrize("shape", get_args(Presentation.__value__))
def test_a_shape_without_a_case_is_noticed(shape: str) -> None:
    left = [
        case for case in CASES if all(_shape(each["outputType"]) != shape for each in case["sent"])
    ]

    assert _missing(left)


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_answer_under_review_could_have_been_submitted(case: dict[str, Any]) -> None:
    payload = {
        "outputs": [
            {
                "kind": MADE_UP.get(each["outputType"], {}).get("like", each["outputType"]),
                "value": each["value"],
                "bypassed": each["bypassed"],
                "bypass_reason": each["bypassReason"],
            }
            for each in case["annotator"]
        ]
    }

    problems = check_answer_payload(
        payload,
        OUTPUT_TYPE_CATALOG,
        draft=False,
        bypass_reason_required=True,
        empty_lists_allowed=False,
        expected_dimensions=None,
        expected_outputs=None,
    )

    assert problems == ()


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["name"])
def test_every_case_is_written_whole(case: dict[str, Any]) -> None:
    answer = {"outputType", "value", "bypassed", "bypassReason"}
    assert set(case) == {
        *("name", "task", "item", "runType", "annotator", "sent", "problems", "result")
    }
    assert case["item"] in SHARED["items"]
    types = SHARED["tasks"][case["task"]]["outputs"]
    assert [each["outputType"] for each in case["annotator"]] == types
    assert sorted(each["outputType"] for each in case["sent"]) == sorted(types)
    assert all(set(each) == answer for each in case["annotator"])
    assert all(set(each) == answer | {"decision", "reason"} for each in case["sent"])
    assert all(set(each) == {"field", "code"} for each in case["problems"])
    assert (case["result"] is None) is bool(case["problems"])
    if case["result"] is not None:
        assert set(case["result"]) == {"state", "disputeCount"}
        settled = case["result"]["state"] == "finalized"
        assert settled is (case["result"]["disputeCount"] == 0)


def test_the_list_repeats_nothing_marked_in_a_problem() -> None:
    assert "CANARY" not in json.dumps([case["problems"] for case in CASES])
