"""The shared case list for ``validate_task_config`` (design D5; spec task-label-config
"整份設定的檢查").

``task_config_cases.json`` is read by this test and by the frontend checker's test, so
both implementations give the same problems for the same whole config.
"""

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG, default_settings
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.task_config_rules import (
    TaskConfigCatalog,
    TaskSelection,
    validate_task_config,
)
from tests.unit.task.task_config_case_support import (
    CASES_FILE_NAME,
    catalog_from_case,
    selection_from_case,
)

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).resolve().parent / CASES_FILE_NAME).read_text(encoding="utf-8")
)

CODES = {
    "wrong_type",
    "required",
    "unknown_key",
    "unknown_output_type",
    "duplicate_output",
    "selection_mismatch",
    "item_names_invalid",
    "source_mismatch",
}


def _problems(case: dict[str, Any], document: Any) -> list[dict[str, Any]]:
    problems = validate_task_config(document, selection_from_case(case), catalog_from_case(case))
    return [
        {"path": list(problem.path), "code": problem.code, "outputType": problem.output_type}
        for problem in problems
    ]


def test_the_case_names_are_unique() -> None:
    names = [case["name"] for case in CASES]
    assert len(names) == len(set(names))


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_each_case_gives_the_expected_problems(case: dict[str, Any]) -> None:
    document = copy.deepcopy(case["document"])

    assert _problems(case, document) == case["expected"]
    assert document == case["document"]


def test_every_config_code_has_a_case_and_a_clean_case() -> None:
    root_codes = {
        problem["code"]
        for case in CASES
        for problem in case["expected"]
        if problem["outputType"] is None or problem["code"] == "source_mismatch"
    }
    clean = [case for case in CASES if not case["expected"]]

    assert root_codes == CODES
    assert len(clean) >= 4


def test_the_shipped_catalog_accepts_the_shipped_defaults() -> None:
    catalog = TaskConfigCatalog.from_configuration(
        TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
    )
    common = OUTPUT_SETTINGS_CATALOG.common_fields()
    keys = ("entity_recognition", "relation_identification")
    outputs = [
        {"type": key, "config": default_settings(catalog.declarations[key], common, "en")}
        for key in keys
    ]
    outputs[1]["config"]["source_output"] = "entity_recognition"
    document = {"input_type": "item_pair", "item_names": ["premise", ""], "outputs": outputs}

    assert set(catalog.declarations) == set(OUTPUT_TYPE_CATALOG.keys())
    assert catalog.item_name_counts == {"item_pair": 2}
    assert validate_task_config(document, TaskSelection("item_pair", keys), catalog) == []


@pytest.mark.parametrize(
    "document",
    [
        {"input_type": ["single_item"], "outputs": [{"type": ["single_label"], "config": []}]},
        {"input_type": "single_item", "outputs": [None, 1, {"type": {"a": 1}}]},
        None,
    ],
)
def test_odd_values_are_problems_not_exceptions(document: Any) -> None:
    case = next(case for case in CASES if case["name"] == "a valid whole config has no problem")

    problems = _problems(case, document)

    assert problems
    assert {problem["code"] for problem in problems} <= CODES
