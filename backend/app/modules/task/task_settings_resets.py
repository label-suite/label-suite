"""What a basic-info save resets (spec 03-03 Q20; system-design §要被重設的值, §重設).

A change of the categories, the input type or the output types gives the sample the new
categories' suggested value and clears every target threshold. Other source files give the
sample the suggested value of their own record count and leave the thresholds alone.
``plan_resets`` is the one place that decides it, so the impact check and the save agree.
Pure functions; they read the ratios and the registered defaults, never an output type's or
a category's key (Hard Rule 5).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from app.modules.task.agreement_targets import ThresholdReset, reset_key, threshold_resets
from app.modules.task.creation_options import TaskCreationOptions
from app.modules.task.output_types import OutputTypeCatalog
from app.modules.task.task_settings_rules import SettingsSelection, StoredSettings

__all__ = [
    "ResetPlan",
    "SettingReset",
    "plan_resets",
    "suggested_sampling",
]

_SAMPLING_KEY = "sampling_value"
"""The stored mark of a sample that was reset."""


@dataclass(frozen=True)
class SettingReset:
    """One value a basic-info save resets.

    Attributes:
        setting: Which setting.
        current: Its stored value.
        after: Its value after the save.
    """

    setting: Literal["samplingValue"]
    current: int
    after: int


@dataclass(frozen=True)
class ResetPlan:
    """What a save writes besides the section itself, and what it has to tell the user.

    Attributes:
        resets: Every value that changes, the sample first and then the thresholds in the
            order of the new output types; with any, the save needs a confirmation.
        sampling_value: The sample after the save.
        agreement_overrides: Every target threshold after the save.
        reset_setting_keys: The marks after the save.
    """

    resets: tuple[SettingReset | ThresholdReset, ...]
    sampling_value: int
    agreement_overrides: Mapping[str, float]
    reset_setting_keys: tuple[str, ...]

    @classmethod
    def keeping(cls, stored: StoredSettings) -> "ResetPlan":
        """Return the plan of a save that leaves all of them as stored."""
        return cls((), stored.sampling_value, stored.agreement_overrides, stored.reset_setting_keys)


def suggested_sampling(record_count: int, ratios: Sequence[float]) -> int:
    """Return the suggested sample: the count times the highest ratio, rounded half up.

    The product is rounded as the New Task page's ``prefillSampling`` rounds it
    (``Math.round`` of the same floating-point product, so ``x.5`` goes up), then kept
    between 1 and ``record_count - 1`` so it can be stored.

    Args:
        record_count: How many records the task has; at least 2.
        ratios: The dry-run ratios of the chosen categories; none gives 0 before the clamp.
    """
    product = record_count * max(ratios) if ratios else 0.0
    rounded = int(Decimal(product).quantize(Decimal(1), rounding=ROUND_HALF_UP))
    return min(max(rounded, 1), record_count - 1)


def _same_choices(left: SettingsSelection, right: SettingsSelection) -> bool:
    """Return whether both hold the same choices; their order is not a choice."""
    return (
        left.input_type == right.input_type
        and set(left.categories) == set(right.categories)
        and set(left.output_types) == set(right.output_types)
    )


def _marks(
    stored: StoredSettings, selection: SettingsSelection, added: Sequence[str]
) -> tuple[str, ...]:
    """Return the stored marks and ``added``, without those of output types that leave."""
    left = {
        reset_key(key) for key in stored.selection.output_types if key not in selection.output_types
    }
    kept = [key for key in stored.reset_setting_keys if key not in left]
    return (*kept, *(key for key in added if key not in kept))


def plan_resets(
    stored: StoredSettings,
    selection: SettingsSelection,
    options: TaskCreationOptions,
    catalog: OutputTypeCatalog,
    record_count: int | None = None,
) -> ResetPlan:
    """Return what a basic-info save with ``selection`` resets.

    Without a change of any of the three choices or of the files everything stays. With one,
    the sample becomes ``suggested_sampling`` of the record count and the categories' dry-run
    ratios; with other choices every target threshold is cleared as well. A value is listed
    and marked only when it differs afterwards, so a target of an output type that leaves, or
    one equal to its default, is cleared without being listed.

    Args:
        stored: The task's stored settings.
        selection: The new three choices; already checked.
        options: The categories and their ratios.
        catalog: The registered default thresholds.
        record_count: How many records the changed dataset has, at least 2; ``None`` when the
            files stay, and then the stored count applies.

    Returns:
        The values after the save and the changes to tell the user, possibly none.
    """
    before = stored.selection
    same_choices = _same_choices(before, selection)
    if same_choices and record_count is None:
        return ResetPlan.keeping(stored)
    ratios = {category.key: category.dry_run_sample_ratio for category in options.categories()}
    sample = suggested_sampling(
        stored.dataset_record_count if record_count is None else record_count,
        [ratios[key] for key in selection.categories if key in ratios],
    )
    resets: list[SettingReset | ThresholdReset] = []
    added: list[str] = []
    if sample != stored.sampling_value:
        resets.append(SettingReset("samplingValue", stored.sampling_value, sample))
        added.append(_SAMPLING_KEY)
    if same_choices:
        marks = _marks(stored, selection, added)
        return ResetPlan(tuple(resets), sample, stored.agreement_overrides, marks)
    staying = [key for key in selection.output_types if key in before.output_types]
    thresholds = threshold_resets(catalog, staying, stored.agreement_overrides)
    resets.extend(thresholds)
    added.extend(reset_key(reset.output_type) for reset in thresholds)
    return ResetPlan(tuple(resets), sample, {}, _marks(stored, selection, added))
