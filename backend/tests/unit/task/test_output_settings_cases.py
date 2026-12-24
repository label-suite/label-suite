"""The shared case list for ``validate_output_settings`` (design D1; spec task-label-config
"檢查結果有固定的代碼與位置", "序列標註不接受允許重疊").

``output_settings_cases.json`` is read by this test and by the frontend checker's test, so
both implementations give the same problems for the same settings. JSON cannot hold
``NaN`` or ``Infinity`` in a form both sides parse, so those stay in a backend-only test.
"""

import copy
import json
import math
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.output_settings import validate_output_settings
from tests.unit.task.output_settings_case_support import CASES_FILE_NAME, entry_from_case

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).resolve().parent / CASES_FILE_NAME).read_text(encoding="utf-8")
)


def _problems(case: dict[str, Any], settings: Any) -> list[dict[str, Any]]:
    entry, common = entry_from_case(case["outputType"], case["declaration"])
    problems = validate_output_settings(entry, common, settings)
    assert {problem.output_type for problem in problems} <= {case["outputType"]}
    return [{"path": list(problem.path), "code": problem.code} for problem in problems]


def _case(name: str) -> dict[str, Any]:
    return next(case for case in CASES if case["name"] == name)


def test_the_case_names_are_unique() -> None:
    names = [case["name"] for case in CASES]
    assert len(names) == len(set(names))


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_each_case_gives_the_expected_problems(case: dict[str, Any]) -> None:
    settings = copy.deepcopy(case["settings"])

    assert _problems(case, settings) == case["expected"]
    assert settings == case["settings"]


def test_every_kind_and_every_code_is_covered() -> None:
    kinds = {field["kind"] for case in CASES for field in case["declaration"]["fields"]}
    codes = {problem["code"] for case in CASES for problem in case["expected"]}
    clean = {
        field["kind"]
        for case in CASES
        if not case["expected"]
        for field in case["declaration"]["fields"]
    }

    assert (
        kinds
        == clean
        == {
            "label_list",
            "label_tree",
            "tag_list",
            "choice",
            "boolean",
            "number",
            "text",
            "dimension",
            "dimension_list",
        }
    )
    assert codes == {
        "required",
        "wrong_type",
        "blank_item",
        "invalid_color",
        "duplicate_id",
        "too_deep",
        "too_many_nodes",
        "branch_color",
        "not_an_option",
        "below_minimum",
        "not_an_integer",
        "blank_text",
        "too_long",
        "min_not_below_max",
        "step_not_positive",
        "step_exceeds_range",
        "too_few_items",
        "rejected_key",
        "retired_key",
        "unknown_key",
    }


def test_sequence_tagging_does_not_accept_overlapping() -> None:
    """[03-02-S150] (rule half) Scenario: 序列標註不接受允許重疊."""
    case = _case("序列標註不接受允許重疊")
    settings = copy.deepcopy(case["settings"])

    entry, common = entry_from_case("sequence_tagging", case["declaration"])
    problems = validate_output_settings(entry, common, settings)

    assert [(p.output_type, list(p.path), p.code) for p in problems] == [
        ("sequence_tagging", ["allow_overlapping"], "rejected_key")
    ]
    assert settings["allow_overlapping"] is False


def _tree(case_name: str, tree: list[Any]) -> list[dict[str, Any]]:
    case = _case(case_name)
    return _problems(case, {**case["settings"], "label_options": tree})


def test_a_tree_of_501_nodes_has_one_too_many_nodes_only() -> None:
    """[03-02-S112] (rule half) Scenario: 超過上限時三個入口一起擋."""
    valid = "label_tree: a valid tree has no problem"
    leaves = [{"id": f"n{i}", "name": f"n{i}", "color": None, "children": []} for i in range(501)]
    tree = [{"id": "root", "name": "root", "color": None, "children": leaves[:499]}]
    before = copy.deepcopy(tree)

    assert _tree(valid, tree) == []
    tree[0]["children"].append(leaves[499])
    assert _tree(valid, tree) == [{"path": ["label_options"], "code": "too_many_nodes"}]
    assert tree[0]["children"][:499] == before[0]["children"]


def test_an_empty_tree_and_a_coloured_branch_are_blocked_as_they_are() -> None:
    """[03-02-S160] (rule half) Scenario: 沒有根節點或分支被設顏色時擋下."""
    valid = "label_tree: a valid tree has no problem"
    branch = [
        {
            "id": "a",
            "name": "A",
            "color": "#10B981",
            "children": [{"id": "b", "name": "B", "color": None, "children": []}],
        }
    ]
    before = copy.deepcopy(branch)

    assert _tree(valid, []) == [{"path": ["label_options"], "code": "required"}]
    assert _tree(valid, branch) == [{"path": ["label_options", 0, "color"], "code": "branch_color"}]
    assert branch == before
    assert branch[0]["color"] == "#10B981"


def test_the_shape_and_order_of_the_problem_list() -> None:
    """Scenario: 問題清單的形狀與排序."""
    case = _case("問題清單的形狀與排序")

    entry, common = entry_from_case("multi_dimension", case["declaration"])
    problems = validate_output_settings(entry, common, copy.deepcopy(case["settings"]))

    assert [(p.output_type, p.path, p.code) for p in problems] == [
        ("multi_dimension", ("dimensions", 0, "min"), "min_not_below_max"),
        ("multi_dimension", ("dimensions", 1, "step"), "step_not_positive"),
        ("multi_dimension", ("legacy",), "unknown_key"),
    ]


@pytest.mark.parametrize("value", [math.nan, math.inf, -math.inf, 10**400])
def test_a_number_a_double_cannot_hold_is_wrong_type(value: float) -> None:
    number = _case("number: the minimum itself has no problem")
    dimension = _case("dimension: a valid dimension has no problem")

    assert _problems(number, {**number["settings"], "max_selections": value}) == [
        {"path": ["max_selections"], "code": "wrong_type"}
    ]
    assert _problems(dimension, {**dimension["settings"], "step": value}) == [
        {"path": ["step"], "code": "wrong_type"}
    ]


@pytest.mark.parametrize("settings", [None, [], "entities"])
def test_settings_that_are_not_an_object_are_wrong_type(settings: Any) -> None:
    case = _case("label_list: a valid list has no problem")

    assert _problems(case, settings) == [{"path": [], "code": "wrong_type"}]
