"""An answer rule that names a settings field must name a real one (annotation-history D7).

Covers the spec ``annotation-answer-format`` scenario "規則指到不存在的設定欄位時服務起不來" and the
spec ``annotation-submission`` scenario "規則指錯欄位時起不來". The declarations are the shipped
ones of one output type under another key, so nothing here depends on what one is called.
"""

import copy
import json
from typing import Any

import pytest

from app.modules.task.answer_formats import SETTINGS_RULES
from app.modules.task.output_settings import (
    OUTPUT_SETTINGS_CATALOG,
    OUTPUT_SETTINGS_FILE,
    OutputSettingsCatalog,
    OutputSettingsError,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from tests.support.output_entries import output_entry


def _load(
    declared_as: str, presentation: str, rule: str, field: str | None
) -> OutputSettingsCatalog:
    """Load ``probe_output``, declared like ``declared_as``, with this field named by its rule."""
    shipped = json.loads(OUTPUT_SETTINGS_FILE.read_text("utf-8"))
    (declared,) = [e for e in shipped["outputTypes"] if e["key"] == declared_as]
    probe = copy.deepcopy(declared) | {"key": "probe_output", "entitySource": None}
    entry: dict[str, Any] = output_entry("probe_output", presentation)
    entry["answer_rules"][rule] = field
    catalog = OutputTypeCatalog.from_entries([entry])
    return OutputSettingsCatalog.from_data({**shipped, "outputTypes": [probe]}, catalog)


OVERLAP = ("entity_recognition", "spans", "overlap_setting")
LENGTH = ("free_text", "text", "length_setting")


@pytest.mark.parametrize(
    ("declared_as", "presentation", "rule", "field"),
    [
        (*OVERLAP, "allow_overlapping"),
        (*OVERLAP, None),
        ("single_label", "labels", "label_setting", "label_options"),
        ("multi_label", "labels", "label_setting", "label_options"),
        ("entity_recognition", "spans", "label_setting", "entities"),
        ("relation_identification", "relations", "label_setting", "relation_types"),
        ("relation_identification", "relations", "label_setting", None),
        (*LENGTH, "max_length"),
        (*LENGTH, None),
    ],
)
def test_a_field_of_its_own_and_of_a_fitting_kind_or_none_loads(
    declared_as: str, presentation: str, rule: str, field: str | None
) -> None:
    """A list, a tree and a tag list all hold what an answer may choose from."""
    loaded = _load(declared_as, presentation, rule, field)

    assert loaded.declaration("probe_output").key == "probe_output"


@pytest.mark.parametrize(
    ("declared_as", "presentation", "rule", "field"),
    [
        pytest.param(*OVERLAP, "not_a_field", id="overlap: missing"),
        pytest.param(*OVERLAP, "entities", id="overlap: a list"),
        pytest.param(*OVERLAP, "snap_unit", id="overlap: a choice"),
        pytest.param(*OVERLAP, "allow_bypass", id="overlap: a shared switch"),
        pytest.param("single_label", "labels", "label_setting", "options", id="label: missing"),
        pytest.param(
            "multi_label", "labels", "label_setting", "max_selections", id="label: number"
        ),
        pytest.param(*LENGTH, "input_instruction", id="length: a text"),
        pytest.param(*LENGTH, "not_a_field", id="length: missing"),
    ],
)
def test_any_other_field_stops_the_start_up_and_is_named(
    declared_as: str, presentation: str, rule: str, field: str
) -> None:
    """規則指錯欄位時起不來: it is missing, of another kind, or not its own."""
    with pytest.raises(OutputSettingsError, match=f"'probe_output'.*{rule}.*'{field}'"):
        _load(declared_as, presentation, rule, field)


@pytest.mark.parametrize("rule", sorted(SETTINGS_RULES))
def test_every_shipped_rule_names_a_field_of_its_output_type(rule: str) -> None:
    named = {
        key: field
        for key in OUTPUT_TYPE_CATALOG.keys()
        if (field := getattr(OUTPUT_TYPE_CATALOG.answer_format(key), rule)) is not None
    }

    assert named
    for key, field in named.items():
        kinds = {f.key: f.kind for f in OUTPUT_SETTINGS_CATALOG.declaration(key).fields}
        assert kinds[field] in SETTINGS_RULES[rule]
