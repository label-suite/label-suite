"""Unit tests for the task creation options (task-new-basics design 決策 1).

``creation_options.json`` is the one source of the New Task categories, input types and
input-field guess cues; it only refers to output types by catalog key, and every catalog
key sits in exactly one category. A file that breaks a rule refuses to build, naming every
problem, so the service cannot start with it. A stand-in configuration and catalog prove
the options come from data, not from code (Hard Rule 5).
"""

import copy
from collections import Counter
from collections.abc import Callable
from typing import Any

import pytest

from app.modules.task.creation_options import (
    DATASET_FILE_MAX_BYTES,
    DATASET_MIN_RECORDS,
    TASK_CREATION_OPTIONS,
    TASK_NAME_MAX_LENGTH,
    TaskCreationOptions,
    TaskCreationOptionsError,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog

CATEGORIES = (
    ("classification", "分類", "Classification", "single", ("single_label", "multi_label")),
    ("regression", "回歸", "Regression", "single", ("single_dimension", "multi_dimension")),
    (
        "sequence",
        "序列",
        "Sequence",
        "multiple",
        ("sequence_tagging", "entity_recognition", "relation_identification"),
    ),
    ("generation", "生成", "Generation", "multiple", ("free_text",)),
)
INPUT_TYPES = (
    ("single_item", "單一項目", "Single item", 1),
    ("item_pair", "項目對", "Item pair", 2),
)
CUES = ("text", "content", "sentence", "passage", "document", "body", "context")


def _catalog(*keys: str) -> OutputTypeCatalog:
    return OutputTypeCatalog.from_entries(
        {"key": key, "group": "single", "name": {"zh-TW": key, "en": key.title()}} for key in keys
    )


def _names(zh: str = "名稱", en: str = "Name") -> dict[str, str]:
    return {"zh-TW": zh, "en": en}


def _valid() -> dict[str, Any]:
    """A two-category configuration over the stand-in catalog ``alpha``, ``beta``, ``gamma``."""
    return {
        "categories": [
            {"key": "first", "name": _names(), "selection": "single", "outputTypes": ["alpha"]},
            {
                "key": "second",
                "name": _names(),
                "selection": "multiple",
                "outputTypes": ["beta", "gamma"],
            },
        ],
        "inputTypes": [{"key": "one", "name": _names(), "inputFieldCount": 1}],
        "autoInputGuess": {"cues": ["text", "body"], "limitWithoutInputType": 1},
    }


STAND_IN = _catalog("alpha", "beta", "gamma")


def test_the_shipped_categories_equal_the_contract_example() -> None:
    entries = TASK_CREATION_OPTIONS.categories()

    assert (
        tuple((c.key, c.name("zh-TW"), c.name("en"), c.selection, c.output_types) for c in entries)
        == CATEGORIES
    )


def test_the_shipped_input_types_cues_and_limits_equal_the_contract_example() -> None:
    inputs = TASK_CREATION_OPTIONS.input_types()
    guess = TASK_CREATION_OPTIONS.auto_input_guess()

    assert (
        tuple((i.key, i.name("zh-TW"), i.name("en"), i.input_field_count) for i in inputs)
        == INPUT_TYPES
    )
    assert guess.cues == CUES
    assert guess.limit_without_input_type == 1
    assert (TASK_NAME_MAX_LENGTH, DATASET_FILE_MAX_BYTES, DATASET_MIN_RECORDS) == (
        100,
        209_715_200,
        2,
    )


def test_each_catalog_output_type_sits_in_exactly_one_category() -> None:
    """[03-02-S57] (configuration half) The eight catalog keys appear once each."""
    placed = Counter(
        key for category in TASK_CREATION_OPTIONS.categories() for key in category.output_types
    )

    assert set(placed) == set(OUTPUT_TYPE_CATALOG.keys())
    assert len(placed) == 8
    assert set(placed.values()) == {1}


def test_a_stand_in_configuration_with_one_category_builds() -> None:
    data = {
        "categories": [
            {
                "key": "classification",
                "name": _names("分類", "Classification"),
                "selection": "single",
                "outputTypes": ["single_label"],
            }
        ],
        "inputTypes": [{"key": "single_item", "name": _names(), "inputFieldCount": 1}],
        "autoInputGuess": {"cues": ["text"], "limitWithoutInputType": 1},
    }

    options = TaskCreationOptions.from_data(data, _catalog("single_label"))

    assert [c.key for c in options.categories()] == ["classification"]
    assert options.categories()[0].output_types == ("single_label",)
    assert [i.key for i in options.input_types()] == ["single_item"]


def _set(path: tuple[str | int, ...], value: Any) -> Callable[[dict[str, Any]], None]:
    def change(data: dict[str, Any]) -> None:
        target: Any = data
        for step in path[:-1]:
            target = target[step]
        target[path[-1]] = value

    return change


CHANGES: dict[str, Callable[[dict[str, Any]], None]] = {
    "legacy_type": _set(("categories", 0, "outputTypes"), ["alpha", "legacy_type"]),
    "unplaced": _set(("categories", 1, "outputTypes"), ["beta"]),
    "placed twice": _set(("categories", 0, "outputTypes"), ["alpha", "beta"]),
    "no en name": _set(("categories", 0, "name"), {"zh-TW": "甲"}),
    "no zh-TW input name": _set(("inputTypes", 0, "name"), {"en": "One"}),
    "selection any": _set(("categories", 0, "selection"), "any"),
    "input field count 0": _set(("inputTypes", 0, "inputFieldCount"), 0),
    "input field count true": _set(("inputTypes", 0, "inputFieldCount"), True),
    "limit 0": _set(("autoInputGuess", "limitWithoutInputType"), 0),
    "repeated cue": _set(("autoInputGuess", "cues"), ["text", "text"]),
    "upper-case cue": _set(("autoInputGuess", "cues"), ["Text"]),
    "empty cue": _set(("autoInputGuess", "cues"), [""]),
    "key with hyphen": _set(("categories", 0, "key"), "first-one"),
    "repeated category key": _set(("categories", 1, "key"), "first"),
    "no categories": _set(("categories",), []),
    "no input types": _set(("inputTypes",), []),
}
"""One rule broken per entry, applied to a copy of ``_valid()``."""


def _broken(change: str) -> Any:
    if change == "not an object":
        return ["categories"]
    data = copy.deepcopy(_valid())
    CHANGES[change](data)
    return data


@pytest.mark.parametrize(
    ("change", "named"),
    [
        ("legacy_type", "legacy_type"),
        ("unplaced", "gamma"),
        ("placed twice", "beta"),
        ("no en name", "en"),
        ("no zh-TW input name", "zh-TW"),
        ("selection any", "selection"),
        ("input field count 0", "inputFieldCount"),
        ("input field count true", "inputFieldCount"),
        ("limit 0", "limitWithoutInputType"),
        ("repeated cue", "text"),
        ("upper-case cue", "Text"),
        ("empty cue", "cue"),
        ("key with hyphen", "first-one"),
        ("repeated category key", "first"),
        ("no categories", "categories"),
        ("no input types", "inputTypes"),
        ("not an object", "object"),
    ],
)
def test_a_configuration_that_breaks_a_rule_refuses_to_build(change: str, named: str) -> None:
    """Scenario: 設定引用不在名單的輸出類型時服務起不來 (and the other rules)."""
    with pytest.raises(TaskCreationOptionsError) as raised:
        TaskCreationOptions.from_data(_broken(change), STAND_IN)

    assert named in str(raised.value)


def test_the_error_names_every_problem_at_once() -> None:
    data = _broken("legacy_type")
    data["categories"][1]["selection"] = "any"
    data["inputTypes"][0]["inputFieldCount"] = -1
    data["autoInputGuess"]["cues"] = ["Text", "body", "body"]

    with pytest.raises(TaskCreationOptionsError) as raised:
        TaskCreationOptions.from_data(data, STAND_IN)

    message = str(raised.value)
    for named in ("legacy_type", "selection", "inputFieldCount", "Text", "body"):
        assert named in message
