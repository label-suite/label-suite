"""Unit tests for the output-type catalog (task-list design 決策 5; clarification D2).

The catalog is the one source of the output types' keys, order, names and tag groups; the
names must equal spec 03-01 Q31 word for word. A catalog that breaks a rule (key format,
duplicate key, a language without a name) refuses to build, so the service cannot start
with it. A stand-in catalog proves the list comes from data, not from code (Hard Rule 5).
"""

from typing import Any

import pytest

from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    OutputTypeCatalogError,
)

KEYS = (
    "single_label",
    "multi_label",
    "single_dimension",
    "multi_dimension",
    "sequence_tagging",
    "entity_recognition",
    "relation_identification",
    "free_text",
)
ZH_TW_NAMES = (
    "單一標籤",
    "多標籤",
    "單維度",
    "多維度",
    "序列標註",
    "實體辨識",
    "關係識別",
    "自由文字",
)
EN_NAMES = (
    "Single Label",
    "Multi-Label",
    "Single Dimension",
    "Multi-Dimension",
    "Sequence Tagging",
    "Entity Recognition",
    "Relation Identification",
    "Free Text",
)
GROUPS = ("single", "single", "scoring", "scoring", "sequence", "sequence", "relation", "pairs")


def _entry(key: str, zh: str = "名稱", en: str = "Name", group: str = "single") -> dict[str, Any]:
    return {"key": key, "group": group, "name": {"zh-TW": zh, "en": en}}


def test_the_catalog_lists_the_eight_output_types_in_order() -> None:
    assert OUTPUT_TYPE_CATALOG.keys() == KEYS


@pytest.mark.parametrize(("locale", "names"), [("zh-TW", ZH_TW_NAMES), ("en", EN_NAMES)])
def test_the_names_equal_spec_q31_word_for_word(locale: str, names: tuple[str, ...]) -> None:
    assert tuple(OUTPUT_TYPE_CATALOG.name(key, locale) for key in KEYS) == names
    options = OUTPUT_TYPE_CATALOG.options(locale)
    assert tuple((o.key, o.name, o.group) for o in options) == tuple(
        zip(KEYS, names, GROUPS, strict=True)
    )


def test_is_known_tells_listed_keys_from_others() -> None:
    assert OUTPUT_TYPE_CATALOG.is_known("entity_recognition")
    for unknown in ("sentiment", "entity_recog", "Single_Label", ""):
        assert not OUTPUT_TYPE_CATALOG.is_known(unknown)


def test_a_stand_in_catalog_lists_exactly_its_own_entries() -> None:
    catalog = OutputTypeCatalog.from_entries(
        [_entry("free_text", en="Free"), _entry("alpha", en="Alpha"), _entry("beta", en="Beta")]
    )

    assert catalog.keys() == ("free_text", "alpha", "beta")
    assert [option.key for option in catalog.options("en")] == ["free_text", "alpha", "beta"]
    assert [option.name for option in catalog.options("en")] == ["Free", "Alpha", "Beta"]
    assert not catalog.is_known("single_label")


def test_an_entry_may_name_its_iaa_calculator() -> None:
    catalog = OutputTypeCatalog.from_entries(
        [{**_entry("alpha"), "iaa_calculator": "fixed"}, _entry("beta")]
    )

    assert catalog.iaa_calculator("alpha") == "fixed"
    assert catalog.iaa_calculator("beta") is None
    assert catalog.iaa_calculator("probe_output") is None


def test_no_shipped_output_type_names_an_iaa_calculator_yet() -> None:
    assert [OUTPUT_TYPE_CATALOG.iaa_calculator(key) for key in KEYS] == [None] * len(KEYS)


@pytest.mark.parametrize(
    "entries",
    [
        pytest.param([_entry("Single")], id="upper-case key"),
        pytest.param([_entry("single-label")], id="hyphen in key"),
        pytest.param([_entry("label2")], id="digit in key"),
        pytest.param([_entry("")], id="empty key"),
        pytest.param([_entry("same"), _entry("same")], id="duplicate key"),
        pytest.param([{"key": "a", "group": "single", "name": {"zh-TW": "甲"}}], id="no en"),
        pytest.param([{"key": "a", "group": "single", "name": {"en": "A"}}], id="no zh-TW"),
        pytest.param([_entry("a", zh="")], id="empty name"),
        pytest.param([_entry("a", group="")], id="empty group"),
        pytest.param([{"key": "a", "name": {"zh-TW": "甲", "en": "A"}}], id="no group"),
        pytest.param([{**_entry("a"), "iaa_calculator": 1}], id="IAA calculator is a number"),
        pytest.param([{**_entry("a"), "iaa_calculator": None}], id="IAA calculator is null"),
        pytest.param([{**_entry("a"), "iaa_calculator": ""}], id="empty IAA calculator"),
        pytest.param([], id="empty catalog"),
    ],
)
def test_a_catalog_that_breaks_a_rule_refuses_to_build(entries: list[dict[str, Any]]) -> None:
    with pytest.raises(OutputTypeCatalogError):
        OutputTypeCatalog.from_entries(entries)
