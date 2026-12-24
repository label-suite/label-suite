"""Unit tests for ``plan_resets`` and ``suggested_sampling`` (task-settings-edit design D5;
system-design §要被重設的值; clarification Q4).

Only a change of the three choices plans a reset; the sample becomes the declared record
count times the highest dry-run ratio of the new categories, rounded half up like the New
Task page's ``prefillSampling`` and kept between 1 and the count minus 1; a sample equal
to the current one is not listed. The ratios come from the shipped creation options.

The same change clears every target threshold (iaa-metric-registry sd §重設): only the ones
still in the task whose value in force changes are listed and marked, after the sample. The
catalog of these tests is a stand-in, so no default threshold is copied from the shipped one.
"""

from typing import Any

import pytest

from app.modules.task.agreement_targets import ThresholdReset
from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.task_settings_resets import (
    ResetPlan,
    SettingReset,
    plan_resets,
    suggested_sampling,
)
from app.modules.task.task_settings_rules import SettingsSelection, StoredSettings
from tests.support.output_entries import LABELS_ANSWER
from tests.support.task_settings import stored_settings

RATIOS = {c.key: c.dry_run_sample_ratio for c in TASK_CREATION_OPTIONS.categories()}

# The same inputs as prefillSampling's tests in
# frontend/src/features/task-management/task-new/startup/startup-rules.test.ts, then x.5
# products, with what prefillSampling returns for each before the clamp.
PREFILL_TABLE: list[tuple[int, list[float], int]] = [
    (100, [0.12], 12),
    (100, [0.12, 0.18], 18),
    (2, [0.12], 0),
    (200, [0.12, 0.18], 36),
    (100, [0.2], 20),
    (100, [], 0),
    (25, [0.18], 5),
    (50, [0.15], 8),
    (10, [0.15], 2),
    (70, [0.15], 11),
    (5, [0.5], 3),
    (9, [0.5], 5),
]


@pytest.mark.parametrize(("total", "ratios", "prefill"), PREFILL_TABLE)
def test_the_suggestion_matches_the_new_task_prefill_within_the_clamp(
    total: int, ratios: list[float], prefill: int
) -> None:
    assert suggested_sampling(total, ratios) == min(max(prefill, 1), total - 1)


def test_the_suggestion_is_kept_between_one_and_the_count_minus_one() -> None:
    assert suggested_sampling(2, [0.9]) == 1
    assert suggested_sampling(2, [0.1]) == 1
    assert suggested_sampling(10, [1.0]) == 9


SELECTION = SettingsSelection(("classification",), "single_item", ("single_label",))


def _selection(
    *,
    categories: tuple[str, ...] = SELECTION.categories,
    input_type: str = SELECTION.input_type,
    output_types: tuple[str, ...] = SELECTION.output_types,
) -> SettingsSelection:
    return SettingsSelection(categories, input_type, output_types)


def _plan(stored: StoredSettings, selection: SettingsSelection) -> ResetPlan:
    return plan_resets(stored, selection, TASK_CREATION_OPTIONS, OUTPUT_TYPE_CATALOG)


def test_an_unchanged_choice_keeps_every_stored_value() -> None:
    stored = stored_settings(
        sampling_value=30,
        agreement_overrides={"single_label": 0.9},
        reset_setting_keys=("sampling_value", "target_agreement_overrides.single_label"),
    )

    plan = _plan(stored, SELECTION)

    assert plan == ResetPlan.keeping(stored)
    assert plan == ResetPlan(
        resets=(),
        sampling_value=30,
        agreement_overrides={"single_label": 0.9},
        reset_setting_keys=("sampling_value", "target_agreement_overrides.single_label"),
    )


def test_a_new_category_resets_the_sample_to_its_highest_ratio() -> None:
    top = max(RATIOS, key=lambda key: RATIOS[key])
    stored = stored_settings(sampling_value=30, datasetRecordCount=100)
    selection = _selection(categories=("classification", top))

    plan = _plan(stored, selection)

    expected = suggested_sampling(100, [RATIOS["classification"], RATIOS[top]])
    assert plan.resets == (SettingReset("samplingValue", 30, expected),)
    assert plan.sampling_value == expected
    assert plan.reset_setting_keys == ("sampling_value",)


def test_a_new_input_or_output_type_alone_also_plans_the_reset() -> None:
    stored = stored_settings(sampling_value=30, datasetRecordCount=100)

    by_input = _plan(stored, _selection(input_type="item_pair"))
    by_output = _plan(stored, _selection(output_types=("multi_label",)))

    assert by_input == by_output
    assert by_input.resets == (SettingReset("samplingValue", 30, 12),)


def test_a_reset_to_the_current_sample_is_not_listed() -> None:
    stored = stored_settings(sampling_value=12, datasetRecordCount=100)

    plan = _plan(stored, _selection(output_types=("multi_label",)))

    assert (plan.resets, plan.sampling_value, plan.reset_setting_keys) == ((), 12, ())


SEQUENCE = SettingsSelection(("sequence",), "single_item", ("one", "two", "three"))


def _catalog() -> OutputTypeCatalog:
    """Return ``one`` and ``two`` with a default, ``three`` with none, ``four`` with one."""
    names = {"zh-TW": "名稱", "en": "Name"}
    defaults: dict[str, float | None] = {"one": 0.8, "two": 0.75, "three": None, "four": 0.6}
    return OutputTypeCatalog.from_entries(
        {
            "key": key,
            "group": "sequence",
            "name": names,
            **LABELS_ANSWER,
            "iaa_metric": {"name": names}
            if default is None
            else {"name": names, "default_threshold": default},
        }
        for key, default in defaults.items()
    )


def _sequence(overrides: dict[str, float], marks: tuple[str, ...] = ()) -> StoredSettings:
    """Return a task over the stand-in catalog whose sample is already the suggested one."""
    payload: dict[str, Any] = {
        "categories": list(SEQUENCE.categories),
        "input_type": SEQUENCE.input_type,
        "outputs": list(SEQUENCE.output_types),
        "dataset_record_count": 100,
    }
    return StoredSettings.from_payload(
        name="n",
        sampling_value=15,
        payload=payload,
        agreement_overrides=overrides,
        reset_setting_keys=marks,
    )


def _thresholds(stored: StoredSettings, *output_types: str, **changes: Any) -> ResetPlan:
    selection = SettingsSelection(
        changes.get("categories", SEQUENCE.categories),
        changes.get("input_type", SEQUENCE.input_type),
        output_types,
    )
    return plan_resets(stored, selection, TASK_CREATION_OPTIONS, _catalog())


@pytest.mark.parametrize(
    ("output_types", "changes"),
    [
        (("one", "two", "three"), {"categories": ("regression",)}),
        (("one", "two", "three"), {"input_type": "item_pair"}),
        (("one", "two", "three", "four"), {}),
    ],
    ids=["category", "input type", "output type"],
)
def test_a_change_of_any_choice_clears_every_target(
    output_types: tuple[str, ...], changes: dict[str, Any]
) -> None:
    plan = _thresholds(_sequence({"one": 0.9, "two": 0.6}), *output_types, **changes)

    assert plan.agreement_overrides == {}
    assert plan.resets == (ThresholdReset("one", 0.9, 0.8), ThresholdReset("two", 0.6, 0.75))
    assert plan.reset_setting_keys == (
        "target_agreement_overrides.one",
        "target_agreement_overrides.two",
    )


def test_the_list_follows_the_new_choice_after_the_sample() -> None:
    stored = _sequence({"one": 0.9, "two": 0.6})
    wider = ("sequence", "generation")

    plan = _thresholds(stored, "two", "four", "one", categories=wider)

    assert plan.resets == (
        SettingReset("samplingValue", 15, 18),
        ThresholdReset("two", 0.6, 0.75),
        ThresholdReset("one", 0.9, 0.8),
    )


def test_a_dropped_output_type_is_cleared_without_being_listed() -> None:
    """Scenario: 被取消的輸出類型清掉但不列出."""
    plan = _thresholds(_sequence({"one": 0.9, "two": 0.6}), "one")

    assert plan.resets == (ThresholdReset("one", 0.9, 0.8),)
    assert plan.agreement_overrides == {}


@pytest.mark.parametrize("overrides", [{"one": 0.8}, {"three": 0.4}, {"four": 0.9}, {}])
def test_a_target_whose_value_in_force_stays_is_cleared_without_being_listed(
    overrides: dict[str, float],
) -> None:
    """Equal to the default, an old value without a default, or left over from outside the task."""
    plan = _thresholds(_sequence(overrides), "one", "three", "four")

    assert (plan.resets, plan.agreement_overrides, plan.reset_setting_keys) == ((), {}, ())


def test_a_target_of_zero_is_listed() -> None:
    plan = _thresholds(_sequence({"one": 0.0}), "one")

    assert plan.resets == (ThresholdReset("one", 0.0, 0.8),)


def test_a_mark_stays_until_the_sampling_is_saved_unless_its_output_type_leaves() -> None:
    marks = (
        "sampling_value",
        "target_agreement_overrides.one",
        "target_agreement_overrides.two",
    )

    plan = _thresholds(_sequence({"one": 0.9, "three": 0.4}, marks), "one", "three")

    assert plan.reset_setting_keys == ("sampling_value", "target_agreement_overrides.one")


def test_the_same_choices_in_another_order_reset_nothing() -> None:
    stored = _sequence({"one": 0.9})

    assert _thresholds(stored, "three", "two", "one") == ResetPlan.keeping(stored)


def test_other_files_give_the_sample_their_own_suggestion() -> None:
    """Only the count of the records changes, so the thresholds and their marks stay."""
    mark = "target_agreement_overrides.single_label"
    stored = stored_settings(
        sampling_value=60, agreement_overrides={"single_label": 0.9}, reset_setting_keys=(mark,)
    )

    plan = plan_resets(stored, SELECTION, TASK_CREATION_OPTIONS, OUTPUT_TYPE_CATALOG, 1_698)

    assert plan == ResetPlan(
        resets=(SettingReset("samplingValue", 60, 204),),
        sampling_value=204,
        agreement_overrides={"single_label": 0.9},
        reset_setting_keys=(mark, "sampling_value"),
    )


def test_other_files_that_suggest_the_same_sample_reset_nothing() -> None:
    stored = stored_settings(sampling_value=12, datasetRecordCount=5_000)

    plan = plan_resets(stored, SELECTION, TASK_CREATION_OPTIONS, OUTPUT_TYPE_CATALOG, 100)

    assert plan == ResetPlan.keeping(stored)


def test_other_files_and_choices_together_clear_the_thresholds_too() -> None:
    stored = stored_settings(sampling_value=12, agreement_overrides={"single_label": 0.9})
    selection = _selection(input_type="item_pair")

    plan = plan_resets(stored, selection, TASK_CREATION_OPTIONS, OUTPUT_TYPE_CATALOG, 200)

    assert (plan.sampling_value, plan.agreement_overrides) == (24, {})
