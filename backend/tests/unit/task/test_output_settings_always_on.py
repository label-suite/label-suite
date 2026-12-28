"""Unit tests for the switches an output type cannot turn off (system-design §A).

``alwaysOnKeys`` in ``output_settings.json`` names the switches that stay on for one output
type. A declaration that breaks a rule refuses to build, naming every problem.
``keep_always_on`` turns such a switch on in stored or submitted fragments; which output
types it changes comes from the declaration only (Hard Rule 5).
"""

import copy
import json
from collections.abc import Callable
from typing import Any

import pytest

from app.modules.task.output_settings import (
    OUTPUT_SETTINGS_CATALOG,
    OUTPUT_SETTINGS_FILE,
    OutputSettingsCatalog,
    OutputSettingsError,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG

Raw = dict[str, Any]

ALWAYS_ON = {
    "sequence_tagging": ("allow_bypass",),
    "entity_recognition": ("allow_bypass",),
    "relation_identification": ("allow_bypass",),
    "single_label": (),
    "multi_label": (),
    "single_dimension": (),
    "multi_dimension": (),
    "free_text": (),
}


def _shipped() -> Raw:
    data: Raw = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    return data


def _declaration(data: Raw, key: str) -> Raw:
    declaration: Raw = next(entry for entry in data["outputTypes"] if entry["key"] == key)
    return declaration


def test_the_shipped_declarations_keep_bypass_on_for_three_output_types() -> None:
    declared = {
        key: OUTPUT_SETTINGS_CATALOG.declaration(key).always_on_keys
        for key in OUTPUT_TYPE_CATALOG.keys()
    }

    assert declared == ALWAYS_ON


def _keys(value: object) -> Callable[[Raw], None]:
    def change(data: Raw) -> None:
        _declaration(data, "entity_recognition")["alwaysOnKeys"] = value

    return change


def _missing(data: Raw) -> None:
    del _declaration(data, "entity_recognition")["alwaysOnKeys"]


def _off_by_default(data: Raw) -> None:
    data["commonFields"][0]["default"] = False


def _off_in_the_template(data: Raw) -> None:
    _declaration(data, "entity_recognition")["template"]["allow_bypass"] = False


def _not_in_the_template(data: Raw) -> None:
    del _declaration(data, "entity_recognition")["template"]["allow_bypass"]


VIOLATIONS: dict[str, tuple[Callable[[Raw], None], str]] = {
    "no such field": (_keys(["allow_pass"]), "alwaysOnKeys 'allow_pass' is not one of its"),
    "a list field": (_keys(["entities"]), "alwaysOnKeys 'entities' is not one of its"),
    "not a text": (_keys([["allow_bypass"]]), "alwaysOnKeys ['allow_bypass'] is not one of its"),
    "the key twice": (
        _keys(["allow_bypass", "allow_bypass"]),
        "alwaysOnKeys 'allow_bypass' repeats",
    ),
    "no declaration": (_missing, "alwaysOnKeys is not a list"),
    "off by default": (_off_by_default, "alwaysOnKeys 'allow_bypass' is not on by default"),
    "off in the template": (
        _off_in_the_template,
        "alwaysOnKeys 'allow_bypass' is not on in its template",
    ),
    "not in the template": (
        _not_in_the_template,
        "alwaysOnKeys 'allow_bypass' is not on in its template",
    ),
}


@pytest.mark.parametrize("name", list(VIOLATIONS))
def test_a_declaration_of_always_on_that_breaks_a_rule_refuses_to_load(name: str) -> None:
    """Scenario: 固定的宣告不合規則時服務起不來."""
    data = _shipped()
    breaks, words = VIOLATIONS[name]
    breaks(data)

    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    assert words in str(raised.value)
    assert "(entity_recognition)" in str(raised.value)


def test_every_problem_of_always_on_is_listed_at_once() -> None:
    """Scenario: 固定的宣告不合規則時服務起不來 (all problems)."""
    data = _shipped()
    _keys(["entities", "allow_bypass", "allow_bypass"])(data)
    _off_by_default(data)
    _off_in_the_template(data)

    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    for words in ("'entities' is not one of its", "repeats", "by default", "in its template"):
        assert words in str(raised.value)


def test_keep_always_on_turns_on_only_what_is_declared() -> None:
    sent = {
        "entity_recognition": {"entities": [{"name": "A"}], "allow_bypass": False},
        "sequence_tagging": {"entities": []},
        "single_label": {"label_options": [], "allow_bypass": False},
        "legacy_type": {"allow_bypass": False},
    }
    before = copy.deepcopy(sent)

    kept = OUTPUT_SETTINGS_CATALOG.keep_always_on(sent)

    assert kept == {
        "entity_recognition": {"entities": [{"name": "A"}], "allow_bypass": True},
        "sequence_tagging": {"entities": [], "allow_bypass": True},
        "single_label": {"label_options": [], "allow_bypass": False},
        "legacy_type": {"allow_bypass": False},
    }
    assert list(kept) == list(sent)
    assert sent == before


def test_keep_always_on_follows_the_declaration() -> None:
    """Scenario: 改設定就能多固定一種 (the rule half)."""
    data = _shipped()
    _declaration(data, "single_label")["alwaysOnKeys"] = ["allow_bypass"]
    _declaration(data, "entity_recognition")["alwaysOnKeys"] = []
    catalog = OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)
    off = {"allow_bypass": False}

    assert catalog.keep_always_on({"single_label": off, "entity_recognition": off}) == {
        "single_label": {"allow_bypass": True},
        "entity_recognition": off,
    }
