"""An answer rule that names a settings field must name a real one (annotation-history D7).

Covers the spec ``annotation-answer-format`` scenario "規則指到不存在的設定欄位時服務起不來". The
declarations are the shipped ones of one output type under another key, so nothing here depends
on what an output type is called.
"""

import copy
import json
from typing import Any

import pytest

from app.modules.task.output_settings import (
    OUTPUT_SETTINGS_CATALOG,
    OUTPUT_SETTINGS_FILE,
    OutputSettingsCatalog,
    OutputSettingsError,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from tests.support.output_entries import output_entry


def _load(overlap_setting: str | None) -> OutputSettingsCatalog:
    """Load ``probe_output``, declared like entities, with this field named by its rule."""
    shipped = json.loads(OUTPUT_SETTINGS_FILE.read_text("utf-8"))
    (declared,) = [e for e in shipped["outputTypes"] if e["key"] == "entity_recognition"]
    probe = copy.deepcopy(declared) | {"key": "probe_output"}
    entry: dict[str, Any] = output_entry("probe_output", "spans")
    entry["answer_rules"]["overlap_setting"] = overlap_setting
    catalog = OutputTypeCatalog.from_entries([entry])
    return OutputSettingsCatalog.from_data({**shipped, "outputTypes": [probe]}, catalog)


@pytest.mark.parametrize("field", ["allow_overlapping", None])
def test_a_switch_of_its_own_or_no_field_loads(field: str | None) -> None:
    assert _load(field).declaration("probe_output").key == "probe_output"


@pytest.mark.parametrize(
    "field",
    ["not_a_field", "entities", "snap_unit", "allow_bypass"],
    ids=["missing", "a-list", "a-choice", "a-shared-switch"],
)
def test_any_other_field_stops_the_start_up_and_is_named(field: str) -> None:
    """規則指到不存在的設定欄位時服務起不來: it is missing, no switch, or not its own."""
    with pytest.raises(OutputSettingsError, match=f"'probe_output'.*overlap_setting.*'{field}'"):
        _load(field)


def test_every_shipped_rule_names_a_switch_of_its_output_type() -> None:
    named = {
        key: field
        for key in OUTPUT_TYPE_CATALOG.keys()
        if (field := OUTPUT_TYPE_CATALOG.answer_format(key).overlap_setting) is not None
    }

    assert named
    for key, field in named.items():
        kinds = {f.key: f.kind for f in OUTPUT_SETTINGS_CATALOG.declaration(key).fields}
        assert kinds[field] == "boolean"
