"""Unit tests for ``plan_resets`` and ``suggested_sampling`` (task-settings-edit design D5;
system-design §要被重設的值; clarification Q4).

Only a change of the three choices plans a reset; the sample becomes the declared record
count times the highest dry-run ratio of the new categories, rounded half up like the New
Task page's ``prefillSampling`` and kept between 1 and the count minus 1; a sample equal
to the current one is not listed. The ratios come from the shipped creation options.
"""

import pytest

from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.task_settings_rules import (
    SettingReset,
    SettingsSelection,
    plan_resets,
    suggested_sampling,
)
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


def test_an_unchanged_choice_plans_no_reset() -> None:
    stored = stored_settings(sampling_value=30)

    assert plan_resets(stored, SELECTION, TASK_CREATION_OPTIONS) == ()


def test_a_new_category_resets_the_sample_to_its_highest_ratio() -> None:
    top = max(RATIOS, key=lambda key: RATIOS[key])
    stored = stored_settings(sampling_value=30, datasetRecordCount=100)
    selection = _selection(categories=("classification", top))

    resets = plan_resets(stored, selection, TASK_CREATION_OPTIONS)

    expected = suggested_sampling(100, [RATIOS["classification"], RATIOS[top]])
    assert resets == (SettingReset("samplingValue", 30, expected),)


def test_a_new_input_or_output_type_alone_also_plans_the_reset() -> None:
    stored = stored_settings(sampling_value=30, datasetRecordCount=100)

    by_input = plan_resets(stored, _selection(input_type="item_pair"), TASK_CREATION_OPTIONS)
    by_output = plan_resets(
        stored, _selection(output_types=("multi_label",)), TASK_CREATION_OPTIONS
    )

    assert by_input == by_output == (SettingReset("samplingValue", 30, 12),)


def test_a_reset_to_the_current_sample_is_not_listed() -> None:
    stored = stored_settings(sampling_value=12, datasetRecordCount=100)

    assert (
        plan_resets(stored, _selection(output_types=("multi_label",)), TASK_CREATION_OPTIONS) == ()
    )
