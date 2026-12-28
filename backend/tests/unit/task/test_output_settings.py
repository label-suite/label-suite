"""Unit tests for the output-type settings declarations (design D1; system-design §載入時的驗證).

``output_settings.json`` declares, for every output type of the catalog, the panel fields,
their checks and defaults, the preview kind and flags, and the keys to reject or retire.
The shared ``allow_bypass`` is declared once. A declaration that breaks a rule refuses to
build, naming every problem, so the service cannot start with it (spec task-creation
"建立選項由設定提供並在啟動時驗證").
"""

import copy
import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from app.core.i18n import SUPPORTED_LOCALES
from app.modules.task.output_settings import (
    OUTPUT_SETTINGS_CATALOG,
    OUTPUT_SETTINGS_FILE,
    OutputSettingsCatalog,
    OutputSettingsError,
    default_settings,
    validate_output_settings,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from tests.support.output_entries import LABELS_ANSWER

Raw = dict[str, Any]

PREVIEW_ORDER = {
    "sequence_tagging": 10,
    "entity_recognition": 20,
    "relation_identification": 30,
    "single_label": 40,
    "multi_label": 50,
    "single_dimension": 60,
    "multi_dimension": 70,
    "free_text": 90,
}


def _shipped() -> Raw:
    data: Raw = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    return data


def _declaration(data: Raw, key: str) -> Raw:
    declaration: Raw = next(entry for entry in data["outputTypes"] if entry["key"] == key)
    return declaration


def _keys(key: str) -> list[str]:
    entry = OUTPUT_SETTINGS_CATALOG.declaration(key)
    return [field.key for field in (*entry.fields, *OUTPUT_SETTINGS_CATALOG.common_fields())]


def test_the_shipped_declarations_load() -> None:
    catalog = OutputSettingsCatalog.load(OUTPUT_SETTINGS_FILE, OUTPUT_TYPE_CATALOG)

    for key in OUTPUT_TYPE_CATALOG.keys():
        assert catalog.declaration(key).key == key
        assert catalog.declaration(key).preview_order == PREVIEW_ORDER[key]
    assert sorted(entry["key"] for entry in _shipped()["outputTypes"]) == sorted(PREVIEW_ORDER)


def test_an_unknown_output_type_has_no_declaration() -> None:
    with pytest.raises(KeyError):
        OUTPUT_SETTINGS_CATALOG.declaration("legacy_type")


def test_bypass_is_declared_once_and_comes_last() -> None:
    """Scenario: 無法判定只宣告一處 (the shipped half)."""
    common = OUTPUT_SETTINGS_CATALOG.common_fields()

    assert [(f.key, f.kind, f.required, f.default_for("en")) for f in common] == [
        ("allow_bypass", "boolean", False, True)
    ]
    for key in OUTPUT_TYPE_CATALOG.keys():
        keys = _keys(key)
        assert keys[-1] == "allow_bypass"
        assert keys.count("allow_bypass") == 1


def test_bypass_declared_by_an_output_type_refuses_to_load() -> None:
    """Scenario: 無法判定只宣告一處."""
    data = _shipped()
    bypass = copy.deepcopy(data["commonFields"][0])
    _declaration(data, "single_label")["fields"].append(bypass)

    with pytest.raises(OutputSettingsError, match="allow_bypass"):
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)


def test_free_text_declares_no_reference_answer_field() -> None:
    """[03-02-S152] (declaration half) Scenario: 宣告裡的參考答案鍵只是要移除的舊鍵."""
    entry = OUTPUT_SETTINGS_CATALOG.declaration("free_text")

    assert _keys("free_text") == [
        "input_instruction",
        "output_instruction",
        "max_length",
        "allow_bypass",
    ]
    assert entry.retired_keys == ("show_reference", "show_reference_to_annotator")


def test_sequence_tagging_declares_no_overlapping_field() -> None:
    """[03-02-S151] (declaration half) Scenario: 序列標註的面板沒有允許重疊."""
    entry = OUTPUT_SETTINGS_CATALOG.declaration("sequence_tagging")

    assert _keys("sequence_tagging") == ["entities", "snap_unit", "allow_bypass"]
    assert [rejected.key for rejected in entry.rejected_keys] == ["allow_overlapping"]
    assert entry.rejected_keys[0].messages["zh-TW"]


def test_entity_recognition_does_not_allow_overlapping_by_default() -> None:
    entry = OUTPUT_SETTINGS_CATALOG.declaration("entity_recognition")

    overlapping = next(field for field in entry.fields if field.key == "allow_overlapping")
    assert (overlapping.kind, overlapping.required, overlapping.default_for("en")) == (
        "boolean",
        False,
        False,
    )


@pytest.mark.parametrize("locale", SUPPORTED_LOCALES)
@pytest.mark.parametrize("key", list(PREVIEW_ORDER))
def test_every_default_has_no_problem(key: str, locale: str) -> None:
    """Scenario: 預設設定都沒有問題."""
    entry = OUTPUT_SETTINGS_CATALOG.declaration(key)
    common = OUTPUT_SETTINGS_CATALOG.common_fields()

    settings = default_settings(entry, common, locale)

    assert settings["allow_bypass"] is True
    assert validate_output_settings(entry, common, settings) == []


def test_defaults_follow_the_language_and_are_fresh_copies() -> None:
    entry = OUTPUT_SETTINGS_CATALOG.declaration("free_text")
    common = OUTPUT_SETTINGS_CATALOG.common_fields()
    zh = default_settings(entry, common, "zh-TW")
    en = default_settings(entry, common, "en")

    assert zh["input_instruction"] == "請閱讀以下內容"
    assert en["output_instruction"] == "Enter your response"
    single = OUTPUT_SETTINGS_CATALOG.declaration("single_dimension")
    assert default_settings(single, common, "en") == {
        "dimension_name": "score",
        "min": 1,
        "max": 5,
        "step": 1,
        "allow_bypass": True,
    }
    labels = OUTPUT_SETTINGS_CATALOG.declaration("single_label")
    default_settings(labels, common, "en")["label_options"].clear()
    assert default_settings(labels, common, "en")["label_options"]


def _remove_free_text(data: Raw) -> None:
    data["outputTypes"] = [e for e in data["outputTypes"] if e["key"] != "free_text"]


def _add_legacy(data: Raw) -> None:
    legacy = copy.deepcopy(_declaration(data, "single_label"))
    data["outputTypes"].append({**legacy, "key": "legacy_type", "previewOrder": 99})


def _rating_kind(data: Raw) -> None:
    _declaration(data, "multi_label")["fields"][1]["kind"] = "rating"


def _show_reference_field(data: Raw) -> None:
    _declaration(data, "free_text")["fields"][0]["key"] = "show_reference"


def _overlapping_field(data: Raw) -> None:
    field = copy.deepcopy(_declaration(data, "entity_recognition")["fields"][2])
    _declaration(data, "sequence_tagging")["fields"].append(field)


def _blank_english_label(data: Raw) -> None:
    _declaration(data, "multi_dimension")["fields"][0]["label"]["en"] = ""


def _tied_preview_order(data: Raw) -> None:
    _declaration(data, "multi_label")["previewOrder"] = 40


def _empty_single_label_default(data: Raw) -> None:
    _declaration(data, "single_label")["fields"][0]["default"] = []


VIOLATIONS: dict[str, tuple[Callable[[Raw], None], tuple[str, ...]]] = {
    "free_text has no declaration": (_remove_free_text, ("free_text", "no declaration")),
    "legacy_type is not in the catalog": (_add_legacy, ("legacy_type", "not in the catalog")),
    "a kind outside the closed set": (_rating_kind, ("rating",)),
    "free_text uses a retired key": (_show_reference_field, ("show_reference", "retired")),
    "sequence_tagging uses a rejected key": (_overlapping_field, ("allow_overlapping", "rejected")),
    "an English label is empty": (_blank_english_label, ("no en label",)),
    "two preview orders tie": (_tied_preview_order, ("previewOrder 40 repeats",)),
    "a default list is empty": (_empty_single_label_default, ("single_label default", "required")),
}


@pytest.mark.parametrize("name", list(VIOLATIONS))
def test_a_declaration_that_breaks_a_rule_refuses_to_load(name: str) -> None:
    """Scenario: 設定宣告不合規則時服務起不來."""
    data = _shipped()
    breaks, words = VIOLATIONS[name]
    breaks(data)

    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    for word in words:
        assert word in str(raised.value)


def test_every_problem_is_listed_at_once() -> None:
    """Scenario: 設定宣告不合規則時服務起不來 (all problems, not only the first)."""
    data = _shipped()
    others = {name: v for name, v in VIOLATIONS.items() if v[0] is not _remove_free_text}
    for breaks, _ in others.values():
        breaks(data)
    data["outputTypes"] = [e for e in data["outputTypes"] if e["key"] != "relation_identification"]

    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    message = str(raised.value)
    assert "'relation_identification' has no declaration" in message
    for _, words in others.values():
        for word in words:
            assert word in message


def _catalog(*keys: str) -> OutputTypeCatalog:
    return OutputTypeCatalog.from_entries(
        {"key": key, "group": "single", "name": {"zh-TW": key, "en": key}, "iaa_metric": None}
        | LABELS_ANSWER
        for key in keys
    )


def _one_type(**changes: Any) -> Raw:
    data = _shipped()
    declaration = _declaration(data, "single_label")
    data["outputTypes"] = [{**declaration, **changes}]
    return data


@pytest.mark.parametrize(
    ("data", "words"),
    [
        ([], "not an object"),
        ({"commonFields": [], "outputTypes": []}, "commonFields is not a non-empty list"),
        (_one_type(preview="carousel"), "preview 'carousel'"),
        (_one_type(rendersInput="yes"), "rendersInput is not a boolean"),
        (_one_type(previewOrder=1.5), "previewOrder is not an integer"),
        (_one_type(key="Single-Label"), "lower-case"),
        (_one_type(retiredKeys=["label_options"]), "'label_options' is a retired key"),
        (_one_type(rejectedKeys=[{"key": "x", "message": {"en": "x"}}]), "no zh-TW message"),
    ],
)
def test_the_shape_of_a_declaration_is_checked(data: Any, words: str) -> None:
    with pytest.raises(OutputSettingsError, match=words):
        OutputSettingsCatalog.from_data(data, _catalog("single_label"))


@pytest.mark.parametrize(
    ("change", "words"),
    [
        ({"maxLength": 100}, "maxLength is not allowed"),
        ({"addLabel": None}, "no en addLabel"),
        ({"required": "yes"}, "required is not a boolean"),
        ({"hint": {"en": "only English"}}, "no zh-TW hint"),
    ],
)
def test_each_kind_takes_only_its_own_parameters(change: Raw, words: str) -> None:
    data = _shipped()
    field = _declaration(data, "single_label")["fields"][0]
    field.update(change)

    with pytest.raises(OutputSettingsError, match=words):
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)


@pytest.mark.parametrize(
    ("key", "index", "change", "words"),
    [
        ("free_text", 0, {"maxLength": 0}, "maxLength is not a positive integer or null"),
        ("free_text", 2, {"minimum": True}, "minimum is not a number or null"),
        ("free_text", 2, {"integer": None}, "integer is not a boolean"),
        ("multi_dimension", 0, {"minItems": 0}, "minItems is not a positive integer"),
        ("single_dimension", 0, {"dimensionKeys": {"name": "n"}}, "dimensionKeys"),
        (
            "sequence_tagging",
            1,
            {"options": [{"value": "a", "label": {"en": "A", "zh-TW": "A"}}]},
            "options",
        ),
        ("sequence_tagging", 1, {"default": "sentence"}, "not_an_option"),
        ("free_text", 0, {"default": "Read"}, "default is not text in every language"),
    ],
)
def test_the_parameters_of_a_kind_are_checked(
    key: str, index: int, change: Raw, words: str
) -> None:
    data = _shipped()
    _declaration(data, key)["fields"][index].update(change)

    with pytest.raises(OutputSettingsError, match=words):
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)


def test_load_reads_a_file(tmp_path: Path) -> None:
    path = tmp_path / "settings.json"
    path.write_text(json.dumps(_shipped()), encoding="utf-8")

    catalog = OutputSettingsCatalog.load(path, OUTPUT_TYPE_CATALOG)

    assert catalog.declaration("single_label").preview == "single_choice"


def _chain(depth: int) -> list[Raw]:
    tree: list[Raw] = []
    for level in range(depth, 0, -1):
        tree = [{"id": f"l{level}", "name": f"l{level}", "color": None, "children": tree}]
    return tree


def _nine_level_template(data: Raw) -> None:
    template = {"label_options": _chain(9), "max_selections": 0, "allow_bypass": True}
    _declaration(data, "multi_label")["template"] = template


def _template_with_reference(data: Raw) -> None:
    _declaration(data, "free_text")["template"]["show_reference_to_annotator"] = True


def _template_with_blank_english(data: Raw) -> None:
    _declaration(data, "free_text")["template"]["input_instruction"]["en"] = ""


def _zero_max_nodes(data: Raw) -> None:
    _declaration(data, "multi_label")["fields"][0]["maxNodes"] = 0


def _unknown_shape(data: Raw) -> None:
    _declaration(data, "single_label")["prefill"]["shapes"] = ["sentence"]


def _seeds_missing_field(data: Raw) -> None:
    _declaration(data, "single_label")["prefill"]["seeds"] = "labels"


def _source_is_itself(data: Raw) -> None:
    source = _declaration(data, "relation_identification")["entitySource"]
    source["outputType"] = "relation_identification"


def _source_key_is_a_field(data: Raw) -> None:
    _declaration(data, "relation_identification")["entitySource"]["key"] = "relation_types"


ADVANCED: dict[str, tuple[Callable[[Raw], None], tuple[str, ...]]] = {
    "a nine-level template": (_nine_level_template, ("multi_label template (en)", "too_deep")),
    "a template with a retired key": (_template_with_reference, ("retired_key",)),
    "a template with a blank English text": (
        _template_with_blank_english,
        ("free_text template (en)", "blank_text"),
    ),
    "maxNodes is zero": (_zero_max_nodes, ("maxNodes is not a positive integer",)),
    "a shape outside the closed set": (_unknown_shape, ("shape 'sentence'",)),
    "seeds names no own field": (_seeds_missing_field, ("seeds 'labels'",)),
    "the entity source is itself": (_source_is_itself, ("is itself",)),
    "the entity source key is a field key": (_source_key_is_a_field, ("'relation_types'",)),
}


@pytest.mark.parametrize("name", list(ADVANCED))
def test_an_advanced_declaration_that_breaks_a_rule_refuses_to_load(name: str) -> None:
    """Scenario: 進階宣告不合規則時服務起不來 (output_settings.json)."""
    data = _shipped()
    breaks, words = ADVANCED[name]
    breaks(data)

    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    for word in words:
        assert word in str(raised.value)


def test_every_advanced_problem_is_listed_at_once() -> None:
    """Scenario: 進階宣告不合規則時服務起不來 (all problems, not only the first).

    A field that fails to build leaves no declaration to check a template against, so
    the zero ``maxNodes`` stays out of this combination.
    """
    data = _shipped()
    others = {name: v for name, v in ADVANCED.items() if v[0] is not _zero_max_nodes}
    for breaks, _ in others.values():
        breaks(data)

    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    for _, words in others.values():
        for word in words:
            assert word in str(raised.value)


@pytest.mark.parametrize(
    ("change", "words"),
    [
        ({"prefill": []}, "prefill is not an object"),
        ({"prefill": {"shapes": []}}, "shapes is not a non-empty list"),
        ({"prefill": {"shapes": ["label", "label"]}}, "shape 'label' repeats"),
        ({"prefill": {"shapes": ["number"], "seeds": "label_options"}}, "cannot seed"),
        ({"prefill": {"shapes": ["label"], "extra": 1}}, "prefill extra is not allowed"),
        ({"template": "positive"}, "template is not an object"),
        ({"entitySource": {"key": "source_output", "outputType": "legacy"}}, "not in the catalog"),
    ],
)
def test_the_shape_of_an_advanced_declaration_is_checked(change: Raw, words: str) -> None:
    data = _shipped()
    _declaration(data, "single_label").update(change)

    with pytest.raises(OutputSettingsError, match=words):
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)


def test_an_entity_source_needs_triples_and_a_spans_source() -> None:
    data = _shipped()
    _declaration(data, "relation_identification")["prefill"] = None
    _declaration(data, "entity_recognition")["prefill"]["shapes"] = ["label"]
    _declaration(data, "entity_recognition")["prefill"]["seeds"] = None

    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    assert "does not declare the triples shape" in str(raised.value)
    assert "'entity_recognition' does not declare the spans shape" in str(raised.value)


PREFILL = {
    "sequence_tagging": (("spans",), None, None),
    "entity_recognition": (("spans",), None, None),
    "relation_identification": (("triples",), "relation_types", None),
    "single_label": (("label",), "label_options", None),
    "multi_label": (("label_list", "label_paths"), "label_options", "max_selections"),
    "single_dimension": (("number",), None, None),
    "multi_dimension": (("number_map",), "dimensions", None),
    "free_text": (("text",), None, None),
}


def test_the_shipped_advanced_declarations() -> None:
    tree = OUTPUT_SETTINGS_CATALOG.declaration("multi_label").fields[0]

    assert (tree.max_depth, tree.max_nodes, tree.max_text_length) == (8, 500, 100)
    for key, (shapes, seeds, limit) in PREFILL.items():
        prefill = OUTPUT_SETTINGS_CATALOG.declaration(key).prefill
        assert prefill is not None
        assert (prefill.shapes, prefill.seeds, prefill.selection_limit) == (shapes, seeds, limit)
    sources = {
        key: OUTPUT_SETTINGS_CATALOG.declaration(key).entity_source
        for key in OUTPUT_TYPE_CATALOG.keys()
    }
    relation = sources.pop("relation_identification")
    assert relation is not None
    assert (relation.key, relation.output_type) == ("source_output", "entity_recognition")
    assert set(sources.values()) == {None}


TEMPLATED = [
    key for key in PREVIEW_ORDER if OUTPUT_SETTINGS_CATALOG.declaration(key).template is not None
]
"""The output types with a template; the others use their defaults as the template."""


def test_the_templated_output_types() -> None:
    assert TEMPLATED == [
        "sequence_tagging",
        "entity_recognition",
        "relation_identification",
        "multi_dimension",
        "free_text",
    ]


@pytest.mark.parametrize("locale", SUPPORTED_LOCALES)
@pytest.mark.parametrize("key", TEMPLATED)
def test_every_template_has_no_problem(key: str, locale: str) -> None:
    entry = OUTPUT_SETTINGS_CATALOG.declaration(key)
    common = OUTPUT_SETTINGS_CATALOG.common_fields()
    assert entry.template is not None

    template = entry.template.settings_for(locale)

    assert validate_output_settings(entry, common, template) == []
    assert template["allow_bypass"] is True


def test_templates_follow_the_language_and_carry_no_reference_key() -> None:
    """Scenario: 宣告裡的參考答案鍵只是要移除的舊鍵 (template half)."""
    template = OUTPUT_SETTINGS_CATALOG.declaration("free_text").template

    assert template is not None
    zh, en = template.settings_for("zh-TW"), template.settings_for("en")
    assert set(en) == {"input_instruction", "output_instruction", "max_length", "allow_bypass"}
    assert "show_reference" not in en
    assert "show_reference_to_annotator" not in zh
    assert en["input_instruction"] == "Read the following content"
    assert zh["input_instruction"] == "請閱讀以下內容"
    en["max_length"] = 1
    assert template.settings_for("en")["max_length"] == 512
