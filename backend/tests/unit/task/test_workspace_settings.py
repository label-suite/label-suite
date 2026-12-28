"""What the workspace needs of the frozen settings, and when they are incomplete.

Spec annotation-workspace "輸出類型是空的不以預設內容頂替" and annotation-workspace-access
"外框只有列出的欄位" (change annotation-answering 3.3). The output types are read from the
shipped declarations, so a new one is covered without a change here.
"""

import copy
from collections.abc import Mapping
from typing import Any

import pytest

from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.workspace_settings import (
    SettingsGap,
    WorkspaceCatalog,
    WorkspaceOutputs,
    workspace_outputs,
)
from tests.support.frozen_settings import default_fragments as fragments
from tests.support.task_settings import declared_keys

CATALOG = WorkspaceCatalog(OUTPUT_TYPE_CATALOG, OUTPUT_SETTINGS_CATALOG)
REQUIRED = [
    (key, setting)
    for key in declared_keys()
    for field in OUTPUT_SETTINGS_CATALOG.declaration(key).fields
    if field.required
    for setting in field.settings_keys()
]
OPTIONAL = [
    (key, field.key)
    for key in declared_keys()
    for field in OUTPUT_SETTINGS_CATALOG.declaration(key).fields
    if not field.required
]


def stored(configs: Mapping[str, Any], **more: Any) -> StoredSettings:
    return StoredSettings.from_payload(
        name="t",
        sampling_value=0,
        payload={
            "categories": ["CANARY-category"],
            "input_type": "single_item",
            "outputs": list(configs),
            "output_configs": configs,
            "field_role_map": {"CANARY-column": "input"},
            **more,
        },
        agreement_overrides={},
        reset_setting_keys=(),
    )


def read(configs: Mapping[str, Any], **more: Any) -> WorkspaceOutputs:
    return workspace_outputs(stored(configs, **more), CATALOG)


def test_every_output_type_is_there_in_the_stored_order() -> None:
    keys = list(reversed(declared_keys()))

    found = read(fragments(*keys))

    assert found.problem is None
    assert [each.entry.key for each in found.outputs] == keys


@pytest.mark.parametrize("key", declared_keys())
def test_only_declared_settings_get_out(key: str) -> None:
    """Scenario: 每一種輸出類型只給登錄的設定."""
    entry = OUTPUT_SETTINGS_CATALOG.declaration(key)
    declared = {name for field in entry.fields for name in field.settings_keys()}
    extra = [
        "CANARY-key",
        *entry.retired_keys,
        *(each.key for each in entry.rejected_keys),
        *([entry.entity_source.key] if entry.entity_source is not None else []),
    ]
    config = fragments(key)
    config[key].update(dict.fromkeys(extra, "CANARY-value"))

    [output] = read(config, prefill_fields={key: "CANARY-column"}).outputs

    assert set(output.settings) == declared
    assert "allow_bypass" not in output.settings
    assert "CANARY" not in repr(dict(output.settings))


def test_the_settings_are_a_copy_of_the_stored_ones() -> None:
    config = stored(fragments("single_label"))
    before = copy.deepcopy(config.payload)

    [output] = workspace_outputs(config, CATALOG).outputs

    assert (
        output.settings["label_options"]
        == before["output_configs"]["single_label"]["label_options"]
    )
    assert config.payload == before


@pytest.mark.parametrize("key", declared_keys())
def test_bypass_is_on_where_it_cannot_be_turned_off(key: str) -> None:
    fixed = bool(OUTPUT_SETTINGS_CATALOG.declaration(key).always_on_keys)
    configs = [fragments(key), fragments(key), fragments(key)]
    configs[0][key]["allow_bypass"] = True
    configs[1][key]["allow_bypass"] = False
    del configs[2][key]["allow_bypass"]

    told = [read(config).outputs[0].allows_bypass for config in configs]

    assert told == [True, fixed, True]


def test_three_output_types_always_allow_it() -> None:
    fixed = [
        key for key in declared_keys() if OUTPUT_SETTINGS_CATALOG.declaration(key).always_on_keys
    ]

    assert len(fixed) == 3


def test_no_output_type_is_a_gap() -> None:
    """[04-02-S05] Scenario: 輸出類型是空的要擋."""
    assert read({}) == WorkspaceOutputs((), SettingsGap(None, "no_outputs"))


def test_an_output_type_nobody_registers_is_a_gap() -> None:
    found = read({**fragments("single_label"), "no_such_type": {}})

    assert found == WorkspaceOutputs((), SettingsGap("no_such_type", "unknown_output_type"))


@pytest.mark.parametrize(("key", "setting"), REQUIRED)
@pytest.mark.parametrize("how", ["missing", "null", "another type"])
def test_a_required_setting_that_is_not_there_leaves_nothing(
    key: str, setting: str, how: str
) -> None:
    """Scenario: 缺少必要的設定; the good output type is not kept either."""
    configs = fragments("free_text" if key != "free_text" else "single_label", key)
    if how == "missing":
        del configs[key][setting]
    else:
        configs[key][setting] = None if how == "null" else {}

    found = read(configs)

    assert found.outputs == ()
    assert found.problem is not None
    assert found.problem.output_type == key
    assert found.problem.reason in ("missing_setting", "invalid_dimension")


@pytest.mark.parametrize("key", [None, "single_label"])
def test_a_fragment_that_is_none_is_a_gap(key: str | None) -> None:
    configs = fragments("single_label")
    configs["single_label"] = None if key is None else []

    assert read(configs).problem == SettingsGap("single_label", "missing_setting")


@pytest.mark.parametrize(
    ("key", "setting"),
    [
        (key, field.key)
        for key in declared_keys()
        for field in OUTPUT_SETTINGS_CATALOG.declaration(key).fields
        if field.kind in ("label_list", "label_tree")
    ],
)
@pytest.mark.parametrize("labels", [[], [{"name": " "}], [{}], ["positive"]])
def test_labels_without_a_name_are_a_gap(key: str, setting: str, labels: list[Any]) -> None:
    configs = fragments(key)
    configs[key][setting] = labels

    assert read(configs).problem == SettingsGap(key, "empty_labels")


def test_one_named_label_is_enough() -> None:
    configs = fragments("single_label")
    configs["single_label"]["label_options"] = [{"name": ""}, {"name": "positive"}]

    assert read(configs).problem is None


BAD_DIMENSIONS = [
    {"min": 1, "max": 1},
    {"min": 2, "max": 1},
    {"step": 0},
    {"step": -1},
    {"name": " "},
    {"min": "1"},
    {"max": True},
]


@pytest.mark.parametrize("change", BAD_DIMENSIONS)
def test_a_dimension_nobody_can_score_is_a_gap(change: dict[str, object]) -> None:
    good = {"name": "fluency", "min": 1, "max": 5, "step": 1}
    one = fragments("single_dimension")
    names = {"name": "dimension_name"}
    one["single_dimension"].update({names.get(k, k): v for k, v in {**good, **change}.items()})
    several = fragments("multi_dimension")
    several["multi_dimension"]["dimensions"] = [good, {**good, **change}]

    for key, configs in (("single_dimension", one), ("multi_dimension", several)):
        assert read(configs).problem == SettingsGap(key, "invalid_dimension")


@pytest.mark.parametrize("dimensions", [[], [None], ["fluency"]])
def test_no_dimension_is_a_gap(dimensions: list[Any]) -> None:
    configs = fragments("multi_dimension")
    configs["multi_dimension"]["dimensions"] = dimensions

    assert read(configs).problem == SettingsGap("multi_dimension", "invalid_dimension")


@pytest.mark.parametrize(("key", "setting"), OPTIONAL)
@pytest.mark.parametrize("how", ["missing", "null"])
def test_an_optional_setting_may_be_missing(key: str, setting: str, how: str) -> None:
    """Scenario: 選填的缺了照常."""
    configs = fragments(key)
    if how == "missing":
        configs[key].pop(setting, None)
    else:
        configs[key][setting] = None

    found = read(configs)

    assert found.problem is None
    assert (setting in found.outputs[0].settings) is (how == "null")


def test_a_rule_that_is_newer_than_the_task_does_not_close_it() -> None:
    """Scenario: 選填的缺了照常, a step larger than the range."""
    configs = fragments("single_dimension")
    configs["single_dimension"].update(min=1, max=6, step=7)

    assert read(configs).problem is None


def test_nothing_of_the_settings_is_in_a_repr() -> None:
    configs = fragments("single_label")
    configs["single_label"]["label_options"] = [{"name": "CANARY-label"}]

    assert "CANARY" not in repr(read(configs))
