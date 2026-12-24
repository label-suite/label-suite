"""Unit tests for the task creation options (task-new-basics design 決策 1).

``creation_options.json`` is the one source of the New Task categories, input types and
input-field guess cues; it only refers to output types by catalog key, and every catalog
key sits in exactly one category. A file that breaks a rule refuses to build, naming every
problem, so the service cannot start with it. A stand-in configuration and catalog prove
the options come from data, not from code (Hard Rule 5).
"""

import copy
import json
from collections import Counter
from collections.abc import Callable
from datetime import timedelta
from typing import Any

import pytest

from app.modules.task.creation_options import (
    CONFIG_FILE_MAX_BYTES,
    CREATE_REPLAY_WINDOW,
    DATASET_FILE_MAX_BYTES,
    DATASET_MIN_RECORDS,
    GUIDELINE_ATTACHMENT_MAX_BYTES,
    GUIDELINE_ATTACHMENTS_MAX_COUNT,
    GUIDELINE_TEXT_MAX_LENGTH,
    ITEM_NAME_MAX_LENGTH,
    PREFILL_DISTINCT_VALUES_MAX,
    TASK_CREATION_OPTIONS,
    TASK_NAME_MAX_LENGTH,
    TaskCreationOptions,
    TaskCreationOptionsError,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_FILE, OutputSettingsCatalog
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.service import TaskCreationService
from tests.support.output_entries import LABELS_ANSWER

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
        {
            "key": key,
            "group": "single",
            "name": {"zh-TW": key, "en": key.title()},
            "iaa_metric": None,
            **LABELS_ANSWER,
        }
        for key in keys
    )


def _names(zh: str = "名稱", en: str = "Name") -> dict[str, str]:
    return {"zh-TW": zh, "en": en}


def _valid() -> dict[str, Any]:
    """A two-category configuration over the stand-in catalog ``alpha``, ``beta``, ``gamma``."""
    return {
        "categories": [
            {
                "key": "first",
                "name": _names(),
                "selection": "single",
                "dryRunSampleRatio": 0.12,
                "outputTypes": ["alpha"],
            },
            {
                "key": "second",
                "name": _names(),
                "selection": "multiple",
                "dryRunSampleRatio": 0.18,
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
                "dryRunSampleRatio": 0.2,
                "outputTypes": ["single_label"],
            }
        ],
        "inputTypes": [{"key": "single_item", "name": _names(), "inputFieldCount": 1}],
        "autoInputGuess": {"cues": ["text"], "limitWithoutInputType": 1},
    }

    options = TaskCreationOptions.from_data(data, _catalog("single_label"))

    assert [c.key for c in options.categories()] == ["classification"]
    assert options.categories()[0].output_types == ("single_label",)
    assert options.categories()[0].dry_run_sample_ratio == 0.2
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


def test_the_shipped_item_name_fallbacks_and_new_limits() -> None:
    single, pair = TASK_CREATION_OPTIONS.input_types()

    assert single.item_name_fallbacks is None
    assert single.item_names("en") is None
    assert pair.item_names("zh-TW") == ("句子 A", "句子 B")
    assert pair.item_names("en") == ("Sentence A", "Sentence B")
    assert (CONFIG_FILE_MAX_BYTES, ITEM_NAME_MAX_LENGTH, PREFILL_DISTINCT_VALUES_MAX) == (
        1_048_576,
        100,
        500,
    )


def _pair(item_names: Any) -> dict[str, Any]:
    data = copy.deepcopy(_valid())
    pair: dict[str, Any] = {"key": "pair", "name": _names(), "inputFieldCount": 2}
    if item_names is not None:
        pair["itemNames"] = item_names
    data["inputTypes"].append(pair)
    return data


@pytest.mark.parametrize(
    ("item_names", "named"),
    [
        ([_names("甲", "A")], "inputTypes[1] itemNames is not a list of 2"),
        ([_names("甲", "A"), {"zh-TW": "乙"}], "inputTypes[1] itemNames[1] has no en name"),
        ([_names("甲", "A"), _names("乙", "")], "inputTypes[1] itemNames[1] has no en name"),
        (None, "inputTypes[1] takes 2 input fields but has no itemNames"),
        ("A, B", "inputTypes[1] itemNames is not a list of 2"),
    ],
)
def test_item_names_that_break_a_rule_refuse_to_build(item_names: Any, named: str) -> None:
    """Scenario: 進階宣告不合規則時服務起不來 (creation_options.json)."""
    with pytest.raises(TaskCreationOptionsError) as raised:
        TaskCreationOptions.from_data(_pair(item_names), STAND_IN)

    assert named in str(raised.value)


def test_item_names_build_and_follow_the_language() -> None:
    options = TaskCreationOptions.from_data(_pair([_names("甲", "A"), _names("乙", "B")]), STAND_IN)

    assert options.input_types()[1].item_names("en") == ("A", "B")
    assert options.input_types()[0].item_names("en") is None


def test_the_shipped_dry_run_sample_ratios_and_guideline_limits() -> None:
    """The four categories' ratios and the guideline and replay limits (Q12)."""
    ratios = [c.dry_run_sample_ratio for c in TASK_CREATION_OPTIONS.categories()]

    assert ratios == [0.12, 0.15, 0.15, 0.18]
    assert (
        GUIDELINE_TEXT_MAX_LENGTH,
        GUIDELINE_ATTACHMENTS_MAX_COUNT,
        GUIDELINE_ATTACHMENT_MAX_BYTES,
    ) == (10_000, 10, 20_971_520)
    assert timedelta(hours=24) == CREATE_REPLAY_WINDOW


_MISSING = object()


@pytest.mark.parametrize(
    "ratio",
    [0, 1, True, "0.12", _MISSING],
    ids=["zero", "one", "true", "string", "missing"],
)
def test_a_dry_run_sample_ratio_that_breaks_the_rule_refuses_to_build(ratio: object) -> None:
    """Scenario: 試標比例不合規則時服務起不來."""
    data = copy.deepcopy(_valid())
    if ratio is _MISSING:
        del data["categories"][0]["dryRunSampleRatio"]
    else:
        data["categories"][0]["dryRunSampleRatio"] = ratio

    with pytest.raises(TaskCreationOptionsError) as raised:
        TaskCreationOptions.from_data(data, STAND_IN)

    assert "categories[0] 'first' dryRunSampleRatio" in str(raised.value)


def test_another_output_type_can_keep_bypass_on_by_configuration_only() -> None:
    """Scenario: 改設定就能多固定一種."""
    declarations = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    single = next(d for d in declarations["outputTypes"] if d["key"] == "single_label")
    single["alwaysOnKeys"] = ["allow_bypass"]
    service = TaskCreationService(
        options=TASK_CREATION_OPTIONS,
        catalog=OUTPUT_TYPE_CATALOG,
        settings=OutputSettingsCatalog.from_data(declarations, OUTPUT_TYPE_CATALOG),
    )

    outputs = [o for c in service.options("en").categories for o in c.output_types]

    fixed = {
        output.key
        for output in outputs
        for field in output.settings.fields
        if field.kind == "boolean" and field.always_on
    }
    assert fixed == {
        "single_label",
        "sequence_tagging",
        "entity_recognition",
        "relation_identification",
    }
