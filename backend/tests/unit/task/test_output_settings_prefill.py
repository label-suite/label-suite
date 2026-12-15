"""The declared selection limit of a prefill (clarification Q26; system-design §載入時多加的驗證).

``prefill.selectionLimit`` names the output type's own ``number`` field whose value caps
how many nodes one record of the dataset may select (03-02-S157); it is allowed only with
a list shape. A declaration that breaks it refuses to load, naming every problem.
"""

import json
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


def _with_limit(key: str, limit: object) -> Raw:
    data: Raw = json.loads(OUTPUT_SETTINGS_FILE.read_text(encoding="utf-8"))
    declaration = next(entry for entry in data["outputTypes"] if entry["key"] == key)
    declaration["prefill"]["selectionLimit"] = limit
    return data


def test_only_multi_label_declares_a_selection_limit() -> None:
    limits = {
        key: entry.selection_limit
        for key in OUTPUT_TYPE_CATALOG.keys()
        if (entry := OUTPUT_SETTINGS_CATALOG.declaration(key).prefill) is not None
    }

    assert limits.pop("multi_label") == "max_selections"
    assert len(limits) == 7
    assert set(limits.values()) == {None}


@pytest.mark.parametrize(
    ("key", "limit", "words"),
    [
        (
            "multi_label",
            "label_options",
            ("(multi_label) prefill selectionLimit 'label_options' is not one of its own number",),
        ),
        ("multi_label", "max_picks", ("selectionLimit 'max_picks' is not one of its own number",)),
        ("multi_label", 3, ("selectionLimit 3 is not one of its own number",)),
        (
            "free_text",
            "max_length",
            ("(free_text) prefill selectionLimit needs the label_list or label_paths shape",),
        ),
        (
            "single_label",
            "label_options",
            ("is not one of its own number", "needs the label_list or label_paths shape"),
        ),
    ],
)
def test_a_selection_limit_that_breaks_a_rule_refuses_to_load(
    key: str, limit: object, words: tuple[str, ...]
) -> None:
    """Scenario: 進階宣告不合規則時服務起不來 (selectionLimit)."""
    with pytest.raises(OutputSettingsError) as raised:
        OutputSettingsCatalog.from_data(_with_limit(key, limit), OUTPUT_TYPE_CATALOG)

    for word in words:
        assert word in str(raised.value)


def test_a_missing_selection_limit_is_none() -> None:
    data = _with_limit("multi_label", None)
    del next(e for e in data["outputTypes"] if e["key"] == "multi_label")["prefill"][
        "selectionLimit"
    ]

    catalog = OutputSettingsCatalog.from_data(data, OUTPUT_TYPE_CATALOG)

    prefill = catalog.declaration("multi_label").prefill
    assert prefill is not None
    assert prefill.selection_limit is None
